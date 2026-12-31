/**
 * FluxStack CLI - Build Command
 * Build the application for production
 */

import type { CLICommand } from '../command-registry'
import { FluxStackBuilder } from '@core/build'
import { buildConfig, fluxStackConfig } from '@config'
import { buildLogger } from '@core/utils/build-logger'
import { securityCheckEnabled, startSecurityCheck } from '../security-notice'

export const buildCommand: CLICommand = {
  name: 'build',
  description: 'Build the application for production',
  category: 'Build',
  usage: 'flux build [options]',
  examples: [
    'flux build                  # Build both frontend and backend',
    'flux build --frontend-only  # Build only frontend',
    'flux build --backend-only   # Build only backend',
    'flux build --skip-type-check # Full build, even with type errors',
  ],
  options: [
    {
      name: 'frontend-only',
      description: 'Build only frontend',
      type: 'boolean',
    },
    {
      name: 'backend-only',
      description: 'Build only backend',
      type: 'boolean',
    },
    {
      name: 'skip-type-check',
      description: 'Do not check the types (BUILD_TYPE_CHECK=false does the same)',
      type: 'boolean',
    },
  ],
  handler: async (_args, options) => {
    // Hooks de build de plugins não rodam aqui: os plugins só são registrados em app/server/index.ts,
    // e importá-lo inicia o servidor. Ver "Build Hooks" em
    // https://github.com/FluxStackCore/FluxStack/blob/main/LLMD/core/build-system.md
    const security = startSecurityCheck({ enabled: securityCheckEnabled(buildConfig.build.securityCheck) })
    const builder = new FluxStackBuilder(fluxStackConfig)

    const result = options['frontend-only']
      ? await builder.buildClient()
      : options['backend-only']
        ? await builder.buildServer()
        : await builder.build(options['skip-type-check'] ? { typeCheck: false } : {})
    // Sem isto, um build quebrado sai com código 0 e o Docker/CI segue em frente.
    if (!result.success) process.exitCode = 1
    const notice = security.finish()
    if (notice) buildLogger.warn(notice)
  },
}
