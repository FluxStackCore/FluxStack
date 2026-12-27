/**
 * FluxStack CLI - Create Command
 *
 * Mesma implementação do bin `create-fluxstack` (core/templates/create-project.ts):
 * copia o framework real e gera CLAUDE.md/README/.env do projeto novo.
 */

import type { CLICommand } from '../command-registry'
import {
  createProject,
  CreateProjectError,
  isRenderMode,
  promptCreateOptions,
  type CreateProjectReporter,
} from '@core/templates/create-project'
import { buildLogger } from '@core/utils/build-logger'

const loggerReporter: CreateProjectReporter = {
  start: (message) => buildLogger.info(`⏳ ${message}`),
  succeed: (message) => buildLogger.success(`✅ ${message}`),
  fail: (message) => buildLogger.error(`❌ ${message}`),
  warn: (message) => buildLogger.warn(`⚠️ ${message}`),
  info: (message) => buildLogger.info(message),
}

export const createCommand: CLICommand = {
  name: 'create',
  description: 'Create a new FluxStack project',
  category: 'Project',
  usage: 'flux create [project-name] [--mode ssr|spa] [--no-install] [--no-git]',
  examples: [
    'flux create                          # Interactive (asks name + render mode)',
    'flux create my-app --mode ssr        # RSC/SSR project (default mode)',
    'flux create my-app --mode spa --no-install --no-git',
  ],
  arguments: [
    {
      name: 'project-name',
      description: 'Name/path of the project ("." = current directory; omit for interactive mode)',
      required: false,
      type: 'string',
    },
  ],
  options: [
    { name: 'mode', description: 'Render mode: "ssr" (default) or "spa"', type: 'string' },
    { name: 'no-install', description: 'Skip dependency installation', type: 'boolean' },
    { name: 'no-git', description: 'Skip git initialization', type: 'boolean' },
  ],
  handler: async (args, options) => {
    const nameArg = typeof args[0] === 'string' ? args[0] : undefined
    const modeOption = options.mode
    if (modeOption !== undefined && !isRenderMode(modeOption)) {
      buildLogger.error('❌ --mode must be "ssr" or "spa"')
      return
    }

    const { projectName, mode } = await promptCreateOptions({
      projectName: nameArg,
      mode: isRenderMode(modeOption) ? modeOption : undefined,
    })

    try {
      const result = await createProject({
        projectName,
        mode,
        install: options['no-install'] !== true,
        git: options['no-git'] !== true,
        reporter: loggerReporter,
      })

      buildLogger.info('')
      buildLogger.success('🎉 Project created successfully!')
      buildLogger.info(`📁 ${result.projectPath}`)
      buildLogger.info('Next steps:')
      if (!result.isCurrentDir) buildLogger.info(`  cd ${projectName}`)
      if (!result.installed) buildLogger.info('  bun install')
      buildLogger.info('  bun run dev')
    } catch (error) {
      if (error instanceof CreateProjectError) {
        buildLogger.error(`❌ ${error.message}`)
        return
      }
      buildLogger.error('❌ Failed to create project:', error instanceof Error ? error.message : String(error))
      throw error
    }
  },
}
