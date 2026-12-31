import { swagger } from '@elysiajs/swagger'
import { Elysia } from 'elysia'
import type { FluxStack, PluginContext } from '@core/plugins/types'
import { getElysiaApp } from '@core/plugins/host-app'
import { appConfig, csrfConfig, serverConfig, pluginsConfig } from '@config'
import { swaggerIntro, swaggerSecuritySchemes, swaggerTags } from '@config/system/swagger.config'
import { pluginClientHooks } from '@core/server/plugin-client-hooks'
import { completeDocument, type OpenApiDocument } from './document'
import { screenFiles, screenHtml, screenStart } from './screen'

type Plugin = FluxStack.Plugin

/** Parse servers from config string format: "url1|desc1,url2|desc2" */
function parseServers(str: string): Array<{ url: string; description: string }> {
  if (!str?.trim()) return []

  return str
    .split(',')
    .map((s) => {
      const [url, desc] = s.split('|').map((p) => p.trim())
      return { url: url || '', description: desc || 'Servidor' }
    })
    .filter((s) => s.url)
}

/** A tela do Swagger e o JSON que ela mostra, com o que falta nele (ver `document.ts`). */
export function documentation(config: NonNullable<Parameters<typeof swagger>[0]>, intro?: string) {
  const source = swagger(config)
  const app = new Elysia({ name: 'fluxstack-documentation' })
  // O que `.use(source)` faria. `app` só responde pelo servidor todo depois de registrado nele.
  Object.assign(source, {
    getGlobalRoutes: () => app['getGlobalRoutes'](),
    getGlobalDefinitions: () => app['getGlobalDefinitions'](),
  })

  const path = config.path ?? '/swagger'
  const json = `${path}/json`
  const hidden = { detail: { hide: true } }
  const handler = source.routes.find((route) => route.path === json)?.handler
  app.get(
    json,
    async (context) => {
      const result: unknown = typeof handler === 'function' ? await handler(context) : handler
      return completeDocument(result as OpenApiDocument, intro)
    },
    hidden,
  )
  const html = screenHtml(config.documentation?.info?.title ?? 'API', path)
  app.get(path, () => new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8' } }), hidden)
  app.get(
    `${path}/start.js`,
    () => {
      const options = { ...config.swaggerOptions, url: json }
      const code = screenStart(options, csrfConfig.cookieName, pluginClientHooks.getHook('onEdenInit'))
      return new Response(code, { headers: { 'content-type': 'text/javascript; charset=utf-8' } })
    },
    hidden,
  )
  const files = screenFiles()
  for (const name of files.names) app.get(`${path}/${name}`, ({ request }) => files.serve(request, `/${name}`), hidden)
  return app
}

export const swaggerPlugin: Plugin = {
  name: 'swagger',
  version: '1.0.0',
  description: 'Documentação da API em /swagger',
  author: 'FluxStack Team',
  priority: 500,
  category: 'documentation',
  tags: ['swagger', 'documentation', 'api'],
  dependencies: [],

  setup: async (context: PluginContext) => {
    if (!pluginsConfig.swaggerEnabled) {
      context.logger.debug('Swagger desligado')
      return
    }

    if (pluginsConfig.swaggerAuthEnabled && !pluginsConfig.swaggerAuthPassword) {
      throw new Error(
        'SWAGGER_AUTH_ENABLED=true precisa de SWAGGER_AUTH_PASSWORD: sem ela a documentação ficaria aberta',
      )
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

      context.logger.debug(`Swagger com senha (usuário: ${pluginsConfig.swaggerAuthUsername})`)
    }

    getElysiaApp(context).use(documentation(config, swaggerIntro))
    context.logger.debug(`Swagger ligado em ${pluginsConfig.swaggerPath}`)
  },

  onServerStart: async (context: PluginContext) => {
    if (!pluginsConfig.swaggerEnabled) return

    const url = `http://${serverConfig.server.host}:${serverConfig.server.port}${pluginsConfig.swaggerPath}`
    context.logger.debug(`Swagger em ${url}`)
  },
}

export default swaggerPlugin
