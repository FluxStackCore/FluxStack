/**
 * FluxStack CLI - Build Command
 * Build the application for production
 */

import type { CLICommand } from '../command-registry'
import { FluxStackBuilder } from '@core/build'
import { fluxStackConfig } from '@config'
import { PluginManager } from '@fluxstack/plugin-kit'
import type { FluxStackConfig } from '@config'
import { pluginClientHooks } from '@core/server/plugin-client-hooks'

export const buildCommand: CLICommand = {
  name: 'build',
  description: 'Build the application for production',
  category: 'Build',
  usage: 'flux build [options]',
  examples: [
    'flux build                  # Build both frontend and backend',
    'flux build --frontend-only  # Build only frontend',
    'flux build --backend-only   # Build only backend',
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
      name: 'production',
      description: 'Build for production (minified)',
      type: 'boolean',
      default: true,
    },
  ],
  handler: async (_args, options, context) => {
    const config = fluxStackConfig

    // Load plugins for build hooks. O PluginManager (de @fluxstack/plugin-kit) é dono do
    // registry; o builder usa esse mesmo registry, sem cópia entre dois registries.
    // `settings` leva a fatia de config de plugins; `clientHooks` é exigido pelo manager.
    const pluginManager = new PluginManager<FluxStackConfig>({
      config,
      settings: config.plugins,
      logger: context.logger,
      clientHooks: {
        register: (hookName: string, jsCode: string) => pluginClientHooks.register(hookName, jsCode),
      },
    })

    try {
      await pluginManager.initialize()
    } catch (error) {
      context.logger.warn('Failed to load plugins for build hooks', { error })
    }

    const builder = new FluxStackBuilder(config, pluginManager.getRegistry())

    const result = options['frontend-only']
      ? await builder.buildClient()
      : options['backend-only']
        ? await builder.buildServer()
        : await builder.build()
    // Sem isto, um build quebrado sai com código 0 e o Docker/CI segue em frente.
    if (!result.success) process.exitCode = 1
  },
}
