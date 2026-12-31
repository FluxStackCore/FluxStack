/**
 * FluxStack CLI - Create Command
 *
 * Mesma implementação do bin `create-fluxstack` (core/templates/create-project.ts):
 * copia o framework real e gera CLAUDE.md/README/.env do projeto novo.
 */

import type { CLICommand } from '../command-registry'
import {
  cdCommand,
  createProject,
  isProjectDatabase,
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
  usage: 'flux create [project-name] [--mode ssr|spa] [--db sqlite|postgres] [--empty] [--no-install] [--no-git]',
  examples: [
    'flux create                          # Interactive (asks name + render mode)',
    'flux create my-app --mode ssr        # RSC/SSR project (default mode)',
    'flux create my-app --db sqlite       # Accounts, sessions and jobs kept in SQLite',
    'flux create my-app --db postgres     # The same, in the Postgres of DATABASE_URL',
    'flux create my-app --empty           # Without the demos',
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
    {
      name: 'db',
      description: 'Database for accounts, sessions and jobs: "sqlite" or "postgres" (default: in memory)',
      type: 'string',
    },
    {
      name: 'empty',
      description: 'Without the demos: a home page, the login API and the health routes',
      type: 'boolean',
    },
    { name: 'no-install', description: 'Skip dependency installation', type: 'boolean' },
    { name: 'no-git', description: 'Skip git initialization', type: 'boolean' },
  ],
  handler: async (args, options) => {
    const nameArg = typeof args[0] === 'string' ? args[0] : undefined
    const modeOption = options.mode
    if (modeOption !== undefined && !isRenderMode(modeOption)) throw new Error('--mode must be "ssr" or "spa"')
    const { db } = options
    if (db !== undefined && !isProjectDatabase(db)) throw new Error('--db must be "sqlite" or "postgres"')

    const { projectName, mode } = await promptCreateOptions({
      projectName: nameArg,
      mode: isRenderMode(modeOption) ? modeOption : undefined,
    })

    const result = await createProject({
      projectName,
      mode,
      db,
      empty: options.empty === true,
      install: options['no-install'] !== true,
      git: options['no-git'] !== true,
      reporter: loggerReporter,
    })

    buildLogger.info('')
    buildLogger.success('🎉 Project created successfully!')
    buildLogger.info(`📁 ${result.projectPath}`)
    buildLogger.info('Next steps:')
    if (!result.isCurrentDir) buildLogger.info(`  ${cdCommand(projectName)}`)
    if (!result.installed) buildLogger.info('  bun install')
    buildLogger.info('  bun run dev')
  },
}
