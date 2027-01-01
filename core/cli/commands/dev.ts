/**
 * FluxStack CLI - Dev Command
 * Start full-stack development server with hot reload
 */

import { rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { createInterface } from 'readline'
import type { CLICommand } from '../command-registry'
import { buildConfig, serverConfig, clientConfig, pluginsConfig } from '../../config/system/index'
import { buildLogger } from '../../utils/build-logger'
import { isProduction } from '../../utils/helpers'
import { projectRoot } from '../../utils/project'
import { missingPagesNotice } from '../../build/app-routes'
import { watchRouteTypes } from '../../build/route-types'
import { watchTypes } from '../../dev/watch-types'
import { securityCheckEnabled, startSecurityCheck } from '../security-notice'

/** Variáveis do processo de dev: as portas digitadas valem mais que as do `.env`. */
export function devEnv(options: Record<string, unknown>): Record<string, string> {
  return {
    PORT: String(options.port),
    VITE_PORT: String(options['frontend-port']),
    FLUXSTACK_MODE: options['backend-only'] === true ? 'backend-only' : 'full-stack',
  }
}

export const devCommand: CLICommand = {
  name: 'dev',
  description: 'Liga o servidor de desenvolvimento, com frontend e backend',
  category: 'Desenvolvimento',
  usage: 'flux dev [opções]',
  examples: [
    'flux dev                    # Liga frontend e backend',
    'flux dev --port 4000        # Em outra porta',
    'flux dev --frontend-only    # Só o frontend (Vite)',
    'flux dev --backend-only     # Só o backend (Elysia)',
  ],
  options: [
    {
      name: 'port',
      short: 'p',
      description: 'Porta do backend',
      type: 'number',
      default: serverConfig.server.port,
    },
    {
      name: 'frontend-port',
      description: 'Porta do frontend',
      type: 'number',
      default: clientConfig.vite.port,
    },
    {
      name: 'frontend-only',
      short: 'f',
      description: 'Liga só o frontend (Vite); só no modo SPA',
      type: 'boolean',
      default: false,
    },
    {
      name: 'backend-only',
      short: 'b',
      description: 'Liga só o backend (Elysia)',
      type: 'boolean',
      default: false,
    },
  ],
  handler: async (_args, options, _context) => {
    const { spawn } = await import('child_process')

    const frontendOnly = options['frontend-only'] === true
    const backendOnly = options['backend-only'] === true

    if (frontendOnly && backendOnly) {
      buildLogger.error('❌ Use --frontend-only ou --backend-only, não os dois')
      process.exit(1)
    }

    // O Vite sozinho só entrega arquivos: com RSC, toda página responderia 404.
    if (frontendOnly && pluginsConfig.rscEnabled) {
      buildLogger.error(
        '❌ --frontend-only só serve ao modo SPA (RSC_ENABLED=false): aqui quem monta as páginas é o servidor',
      )
      buildLogger.info('Use bun run dev, que liga os dois. Só a API: bun run dev:backend')
      process.exit(1)
    }

    // Vizinhos deste arquivo, e não da pasta do projeto: o framework pode estar em node_modules.
    const entryPoint = frontendOnly
      ? join(import.meta.dirname, '../../client/standalone-entry.ts') // só o Vite: não passa pelo servidor do app
      : join(import.meta.dirname, '../../dev/start.ts')
    // O servidor cria este arquivo ao ligar: se ele já existe, está religando.
    const mark = join(tmpdir(), `fluxstack-dev-${process.pid}`)
    rmSync(mark, { force: true })

    const devProcess = spawn('bun', ['--watch', entryPoint], {
      stdio: ['inherit', 'inherit', 'pipe'],
      cwd: projectRoot(),
      env: {
        ...process.env,
        ...devEnv(options),
        FLUXSTACK_DEV_MARK: mark,
        FLUXSTACK_DEV_STARTED: String(performance.timeOrigin),
      },
    })
    // Ligado ao código dos pacotes `live` (só no repositório do FluxStack), o Bun avisa uma vez por arquivo.
    createInterface({ input: devProcess.stderr }).on('line', (line) => {
      if (!/is not in the project directory and will not be watched/.test(line)) console.error(line)
    })
    // Antes do tsc, que lê o que ele escreve.
    const stopRoutes = watchRouteTypes(pluginsConfig.rscEnabled && buildConfig.build.typedLinks)
    const stopTypes = watchTypes()

    const enabled = !isProduction() && securityCheckEnabled(buildConfig.build.securityCheck)
    void startSecurityCheck({ enabled }).ready.then((notice) => {
      if (notice) buildLogger.warn(notice)
    })

    // Aqui, e não no servidor, que religa a cada mudança e repetiria o aviso.
    const missing = !backendOnly && pluginsConfig.rscEnabled ? missingPagesNotice() : null
    if (missing) buildLogger.warn(missing)

    const stop = () => {
      devProcess.kill('SIGTERM')
      setTimeout(() => {
        devProcess.kill('SIGKILL')
        process.exit(0)
      }, 5000)
    }
    process.on('SIGINT', stop).on('SIGTERM', stop)

    devProcess.on('close', (code) => {
      stopRoutes()
      stopTypes()
      rmSync(mark, { force: true })
      process.exit(code || 0)
    })

    // Keep the CLI running until the child process exits
    return new Promise((resolve) => {
      devProcess.on('exit', resolve)
    })
  },
}
