#!/usr/bin/env bun

/**
 * create-fluxstack — bin do pacote npm (`bunx create-fluxstack my-app`).
 *
 * Só cuida de UI (logo, prompts, spinner). A geração em si vive em
 * `core/templates/create-project.ts`, a MESMA implementação usada pelo
 * comando `flux create` (core/cli/commands/create.ts).
 *
 *   create-fluxstack               → modo interativo (pergunta nome + modo)
 *   create-fluxstack my-app        → pergunta só o modo
 *   create-fluxstack . --mode ssr  → pasta atual, sem perguntas
 *   sem terminal (CI, agente)      → não pergunta: SSR; sem nome, sai com 1
 *   --db sqlite                    → contas, sessões e tarefas guardadas em SQLite
 *   --db postgres                  → o mesmo, no Postgres de DATABASE_URL
 *   --empty                        → sem os exemplos: a página inicial, o login pela API e /api/health
 *   --no-install / --no-git        → pula `bun install` / `git init`
 *   create-fluxstack upgrade       → atualiza o projeto da pasta atual (core/templates/upgrade-project.ts)
 */

import { program } from 'commander'
import chalk from 'chalk'
import ora, { type Ora } from 'ora'
import { FLUXSTACK_VERSION } from './core/utils/version'
import { wordDistance } from './core/utils/word-distance'
import {
  cdCommand,
  createProject,
  CreateProjectError,
  isProjectDatabase,
  isRenderMode,
  promptCreateOptions,
  type CreateProjectReporter,
} from './core/templates/create-project'
import { continueUpgrade, UpgradeError, upgradeProject, type UpgradeOptions } from './core/templates/upgrade-project'

const logo = `
⚡ ███████ ██      ██    ██ ██   ██ ███████ ████████  █████   ██████ ██   ██
   ██      ██      ██    ██  ██ ██  ██         ██    ██   ██ ██      ██  ██
   █████   ██      ██    ██   ███   ███████    ██    ███████ ██      █████
   ██      ██      ██    ██  ██ ██       ██    ██    ██   ██ ██      ██  ██
   ██      ███████  ██████  ██   ██ ███████    ██    ██   ██  ██████ ██   ██

${chalk.cyan('💫 Powered by Bun - The Divine Runtime ⚡')}
${chalk.gray(`FluxStack v${FLUXSTACK_VERSION} - Creates full-stack TypeScript apps`)}
`

interface CliOptions {
  install: boolean
  git: boolean
  mode?: string
  db?: string
  empty?: boolean
}

function spinnerReporter(): CreateProjectReporter {
  let spinner: Ora | undefined
  return {
    start: (message) => {
      spinner = ora(message).start()
    },
    succeed: (message) => {
      spinner?.succeed(`✅ ${message}`)
      spinner = undefined
    },
    fail: (message) => {
      spinner?.fail(`❌ ${message}`)
      spinner = undefined
    },
    warn: (message) => console.log(chalk.yellow(`⚠️  ${message}`)),
    info: (message) => console.log(chalk.gray(message)),
  }
}

const HELP_TITLES: Record<string, string> = {
  'Usage:': 'Uso:',
  'Arguments:': 'Argumentos:',
  'Options:': 'Opções:',
  'Commands:': 'Comandos:',
}

program
  .name('create-fluxstack')
  .description('⚡ Cria um projeto FluxStack pronto para rodar')
  .version(FLUXSTACK_VERSION, '-V, --version', 'Mostra a versão')
  .helpOption('-h, --help', 'Mostra a ajuda')
  .configureHelp({ styleTitle: (title) => HELP_TITLES[title] ?? title })
  .usage('[opções] [comando] [nome-do-projeto]')
  .argument('[project-name]', 'Nome do projeto ("." é a pasta atual; sem ele, o comando pergunta)')
  .option('--no-install', 'Não instala as dependências')
  .option('--no-git', 'Não cria o repositório Git')
  .option('--mode <mode>', 'Modo das páginas: "spa" ou "ssr" (sem ele, o comando pergunta)')
  .option('--db <database>', 'Guarda contas, sessões e tarefas num banco: "sqlite" ou "postgres" (padrão: na memória)')
  .option('--empty', 'Sem as demonstrações: uma página inicial, a API de login e as rotas de saúde')
  .action(async (projectNameArg: string | undefined, options: CliOptions) => {
    console.clear()
    console.log(chalk.magenta(logo))

    try {
      if (projectNameArg && wordDistance(projectNameArg.toLowerCase(), 'upgrade') <= 2) {
        throw new CreateProjectError(
          `Você quis dizer \`upgrade\`? Para criar um projeto com esse nome: create-fluxstack ./${projectNameArg}`,
        )
      }
      if (options.mode !== undefined && !isRenderMode(options.mode)) {
        throw new CreateProjectError('--mode aceita "ssr" ou "spa"')
      }
      if (options.db !== undefined && !isProjectDatabase(options.db)) {
        throw new CreateProjectError('--db aceita "sqlite" ou "postgres"')
      }
      const { projectName, mode } = await promptCreateOptions(
        { projectName: projectNameArg, mode: options.mode },
        () => {
          console.log(chalk.gray('\nCancelado.'))
          process.exit(0)
        },
      )

      console.log(chalk.cyan(`\n🚀 Criando o projeto FluxStack ${chalk.bold(projectName)}`))
      console.log(chalk.gray(`🎨 Páginas: ${chalk.bold(mode === 'ssr' ? 'no servidor (RSC)' : 'SPA')}`))

      const result = await createProject({
        projectName,
        mode,
        db: options.db,
        empty: options.empty === true,
        install: options.install,
        git: options.git,
        reporter: spinnerReporter(),
      })

      console.log(chalk.gray(`📁 Pasta: ${result.projectPath}`))
      console.log(chalk.green('\n🎉 Projeto criado!'))
      console.log(chalk.cyan('\nPróximos passos:'))
      if (!result.isCurrentDir) console.log(chalk.white(`  ${cdCommand(projectName)}`))
      if (!result.installed) console.log(chalk.white('  bun install'))
      if (options.db === 'postgres') {
        console.log(
          chalk.white('  bun run db:up') + chalk.gray('   # Postgres no Docker, ou defina DATABASE_URL no .env'),
        )
      }
      console.log(chalk.white('  bun run dev'))
      console.log(chalk.magenta('\nBom trabalho! ⚡'))
      console.log(chalk.gray('\nDepois do `bun run dev`, abra http://localhost:3000'))
    } catch (error) {
      if (error instanceof CreateProjectError) {
        console.log(chalk.red(`❌ ${error.message}`))
      } else {
        console.log(chalk.red('❌ Não foi possível criar o projeto'))
        console.error(error)
      }
      process.exit(1)
    }
  })

interface UpgradeCliOptions {
  dryRun?: boolean
  continue?: boolean
  yes?: boolean
  checks: boolean
  from?: string
}

/** Sem terminal (CI, agente) não pergunta: a atualização fica num branch, e desistir é apagá-lo. */
async function confirmUpgrade(): Promise<boolean> {
  const { default: prompts } = await import('prompts')
  const { go } = await prompts({ type: 'confirm', name: 'go', message: 'Aplicar num branch novo?', initial: true })
  return go === true
}

program
  .command('upgrade')
  .usage('[opções]')
  .description(`Atualiza o projeto da pasta atual para o FluxStack ${FLUXSTACK_VERSION}, num branch novo`)
  .option('--dry-run', 'Só mostra o que mudaria; não escreve nada')
  .option('--continue', 'Continua depois de resolver os conflitos, ou de uma interrupção')
  .option('--from <version>', 'Versão de que o projeto partiu, se a detectada estiver errada')
  .option('--no-checks', 'Não instala nem roda tipos, testes e build no fim')
  .option('-y, --yes', 'Não pergunta antes de aplicar')
  .action(async (options: UpgradeCliOptions) => {
    const upgrade: UpgradeOptions = {
      projectPath: process.cwd(),
      from: options.from,
      dryRun: options.dryRun === true,
      checks: options.checks,
      log: (line) => console.log(line),
      ...(process.stdin.isTTY && !options.yes ? { confirm: confirmUpgrade } : {}),
    }
    try {
      const status = options.continue ? continueUpgrade(upgrade) : await upgradeProject(upgrade)
      if (status === 'conflicts' || status === 'checks-failed') process.exitCode = 1
    } catch (error) {
      if (!(error instanceof UpgradeError)) throw error
      console.error(chalk.red(error.message))
      process.exitCode = 1
    }
  })

program.parse()
