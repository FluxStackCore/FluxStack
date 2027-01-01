/**
 * FluxStack CLI - Create Command
 *
 * Mesma implementação do bin `create-fluxstack` (core/templates/create-project.ts):
 * copia o framework real e gera CLAUDE.md/README/.env do projeto novo.
 */

import { existsSync } from 'fs'
import { join } from 'path'
import type { CLICommand } from '../command-registry'
import type { CreateProjectReporter } from '../../templates/create-project'
import { buildLogger } from '../../utils/build-logger'

const loggerReporter: CreateProjectReporter = {
  start: (message) => buildLogger.info(`⏳ ${message}`),
  succeed: (message) => buildLogger.success(`✅ ${message}`),
  fail: (message) => buildLogger.error(`❌ ${message}`),
  warn: (message) => buildLogger.warn(`⚠️ ${message}`),
  info: (message) => buildLogger.info(message),
}

export const createCommand: CLICommand = {
  name: 'create',
  description: 'Cria um projeto FluxStack',
  category: 'Projeto',
  usage: 'flux create [nome-do-projeto] [--mode ssr|spa] [--db sqlite|postgres] [--empty] [--no-install] [--no-git]',
  examples: [
    'flux create                          # Pergunta o nome e o modo das páginas',
    'flux create meu-app --mode ssr       # Páginas no servidor (o padrão)',
    'flux create meu-app --db sqlite      # Contas, sessões e tarefas no SQLite',
    'flux create meu-app --db postgres    # O mesmo, no Postgres de DATABASE_URL',
    'flux create meu-app --empty          # Sem as demonstrações',
    'flux create meu-app --mode spa --no-install --no-git',
  ],
  arguments: [
    {
      name: 'project-name',
      description: 'Nome ou pasta do projeto ("." é a pasta atual; sem ele, o comando pergunta)',
      required: false,
      type: 'string',
    },
  ],
  options: [
    { name: 'mode', description: 'Modo das páginas: "ssr" (padrão) ou "spa"', type: 'string' },
    {
      name: 'db',
      description: 'Banco das contas, sessões e tarefas: "sqlite" ou "postgres" (padrão: na memória)',
      type: 'string',
    },
    {
      name: 'empty',
      description: 'Sem as demonstrações: uma página inicial, a API de login e as rotas de saúde',
      type: 'boolean',
    },
    { name: 'no-install', description: 'Não instala as dependências', type: 'boolean' },
    { name: 'no-git', description: 'Não cria o repositório Git', type: 'boolean' },
  ],
  handler: async (args, options) => {
    // O gerador não vem no pacote do framework: sai em `create-fluxstack`, com os arquivos que ele copia.
    if (!existsSync(join(import.meta.dirname, '../../templates'))) {
      throw new Error('Para criar outro projeto: bunx create-fluxstack <nome>')
    }
    const { cdCommand, createProject, isProjectDatabase, isRenderMode, promptCreateOptions } = await import(
      '../../templates/create-project'
    )
    const nameArg = typeof args[0] === 'string' ? args[0] : undefined
    const modeOption = options.mode
    if (modeOption !== undefined && !isRenderMode(modeOption)) throw new Error('--mode aceita "ssr" ou "spa"')
    const { db } = options
    if (db !== undefined && !isProjectDatabase(db)) throw new Error('--db aceita "sqlite" ou "postgres"')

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
    buildLogger.success('🎉 Projeto criado!')
    buildLogger.info(`📁 ${result.projectPath}`)
    buildLogger.info('Próximos passos:')
    if (!result.isCurrentDir) buildLogger.info(`  ${cdCommand(projectName)}`)
    if (!result.installed) buildLogger.info('  bun install')
    buildLogger.info('  bun run dev')
  },
}
