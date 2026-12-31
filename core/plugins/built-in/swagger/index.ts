import { swagger } from '@elysiajs/swagger'
import { Elysia } from 'elysia'
import type { FluxStack, PluginContext } from '@core/plugins/types'
import { getElysiaApp } from '@core/plugins/host-app'
import { appConfig, csrfConfig, serverConfig, pluginsConfig } from '@config'
import { swaggerIntro, swaggerSecuritySchemes, swaggerTags } from '@config/system/swagger.config'
import { pluginClientHooks } from '@core/server/plugin-client-hooks'
import { clientScripts, completeDocument, type OpenApiDocument } from './document'

type Plugin = FluxStack.Plugin

/** Parse servers from config string format: "url1|desc1,url2|desc2" */
function parseServers(str: string): Array<{ url: string; description: string }> {
  if (!str?.trim()) return []

  return str
    .split(',')
    .map((s) => {
      const [url, desc] = s.split('|').map((p) => p.trim())
      return { url: url || '', description: desc || 'Server' }
    })
    .filter((s) => s.url)
}

/** Página e JSON do Swagger, com o que falta neles (ver `document.ts`). */
export function documentation(config: NonNullable<Parameters<typeof swagger>[0]>, intro?: string) {
  const source = swagger(config)
  const app = new Elysia({ name: 'fluxstack-documentation' })
  // O que `.use(source)` faria. `app` só responde pelo servidor todo depois de registrado nele.
  Object.assign(source, {
    getGlobalRoutes: () => app['getGlobalRoutes'](),
    getGlobalDefinitions: () => app['getGlobalDefinitions'](),
  })

  for (const { path, handler } of source.routes) {
    app.get(
      path,
      async (context) => {
        const result: unknown = typeof handler === 'function' ? await handler(context) : handler
        if (!(result instanceof Response)) return completeDocument(result as OpenApiDocument, intro)
        const html = await result.clone().text()
        const scripts = clientScripts(csrfConfig.cookieName, pluginClientHooks.getHook('onEdenInit'))
        return new Response(
          html.replace('</head>', () => `${scripts}</head>`),
          { headers: result.headers },
        )
      },
      { detail: { hide: true } },
    )
  }
  return app
}

export const swaggerPlugin: Plugin = {
  name: 'swagger',
  version: '1.0.0',
  description: 'Swagger documentation plugin for FluxStack',
  author: 'FluxStack Team',
  priority: 500,
  category: 'documentation',
  tags: ['swagger', 'documentation', 'api'],
  dependencies: [],

  setup: async (context: PluginContext) => {
    if (!pluginsConfig.swaggerEnabled) {
      context.logger.debug('Swagger plugin disabled')
      return
    }

    if (pluginsConfig.swaggerAuthEnabled && !pluginsConfig.swaggerAuthPassword) {
      throw new Error('SWAGGER_AUTH_ENABLED=true needs SWAGGER_AUTH_PASSWORD: without it the docs would be open')
    }

    // Build servers list
    const servers = parseServers((pluginsConfig.swaggerServers as string) ?? '')
    if (servers.length === 0) {
      // Relativo: vale em qualquer endereço de onde a documentação for aberta.
      servers.push({ url: '/', description: 'Este servidor' })
    }

    // Swagger configuration
    const config = {
      path: (pluginsConfig.swaggerPath as string) ?? '/swagger',
      // Sem versão fixa, a página roda no navegador o que o CDN publicar amanhã.
      scalarVersion: '1.89.0',
      documentation: {
        info: {
          title: (pluginsConfig.swaggerTitle as string) ?? (appConfig.name as string) ?? 'FluxStack API',
          version: pluginsConfig.swaggerVersion || appConfig.version,
          description: pluginsConfig.swaggerDescription || 'API do app',
        },
        servers,
        tags: swaggerTags,
        components: { securitySchemes: swaggerSecuritySchemes },
      },
      exclude: (pluginsConfig.swaggerExcludePaths as string[]) ?? [],
      swaggerOptions: {
        persistAuthorization: pluginsConfig.swaggerPersistAuthorization,
        displayRequestDuration: pluginsConfig.swaggerDisplayRequestDuration,
        filter: pluginsConfig.swaggerEnableFilter,
        showExtensions: pluginsConfig.swaggerShowExtensions,
        tryItOutEnabled: pluginsConfig.swaggerTryItOutEnabled,
      },
    }

    // Add Basic Auth if enabled
    if (pluginsConfig.swaggerAuthEnabled) {
      getElysiaApp(context).onBeforeHandle({ as: 'global' }, ({ request, set, path }) => {
        if (!path.startsWith((pluginsConfig.swaggerPath as string) ?? '/swagger')) return undefined

        const authHeader = request.headers.get('authorization')
        if (!authHeader?.startsWith('Basic ')) {
          set.status = 401
          set.headers['WWW-Authenticate'] = 'Basic realm="Swagger"'
          return { error: 'Informe o usuário e a senha' }
        }

        // Inteiro, sem separar no `:`, que pode estar na senha.
        const login = Buffer.from(authHeader.substring(6), 'base64').toString('utf-8')

        if (login !== `${pluginsConfig.swaggerAuthUsername}:${pluginsConfig.swaggerAuthPassword}`) {
          set.status = 401
          set.headers['WWW-Authenticate'] = 'Basic realm="Swagger"'
          return { error: 'Usuário ou senha incorretos' }
        }
        return undefined
      })

      context.logger.debug(`Swagger auth enabled (user: ${pluginsConfig.swaggerAuthUsername})`)
    }

    getElysiaApp(context).use(documentation(config, swaggerIntro))
    context.logger.debug(`Swagger enabled at ${pluginsConfig.swaggerPath}`)
  },

  onServerStart: async (context: PluginContext) => {
    if (!pluginsConfig.swaggerEnabled) return

    const url = `http://${serverConfig.server.host}:${serverConfig.server.port}${pluginsConfig.swaggerPath}`
    context.logger.debug(`Swagger available at: ${url}`)
  },
}

export default swaggerPlugin
