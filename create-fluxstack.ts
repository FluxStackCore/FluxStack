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

program
  .name('create-fluxstack')
  .description('⚡ Create FluxStack apps with zero configuration')
  .version(FLUXSTACK_VERSION)
  .argument('[project-name]', 'Name of the project to create (use "." for current dir; omit for interactive mode)')
  .option('--no-install', 'Skip dependency installation')
  .option('--no-git', 'Skip git initialization')
  .option('--mode <mode>', 'Render mode: "spa" or "ssr" (skips the prompt)')
  .option(
    '--db <database>',
    'Keep accounts, sessions and jobs in a database: "sqlite" or "postgres" (default: in memory)',
  )
  .option('--empty', 'Without the demos: a home page, the login API and the health routes')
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
        throw new CreateProjectError('--mode must be "ssr" or "spa"')
      }
      if (options.db !== undefined && !isProjectDatabase(options.db)) {
        throw new CreateProjectError('--db must be "sqlite" or "postgres"')
      }
      const { projectName, mode } = await promptCreateOptions(
        { projectName: projectNameArg, mode: options.mode },
        () => {
          console.log(chalk.gray('\nCancelado.'))
          process.exit(0)
        },
      )

      console.log(chalk.cyan(`\n🚀 Creating FluxStack project: ${chalk.bold(projectName)}`))
      console.log(chalk.gray(`🎨 Render mode: ${chalk.bold(mode === 'ssr' ? 'SSR (RSC)' : 'SPA')}`))

      const result = await createProject({
        projectName,
        mode,
        db: options.db,
        empty: options.empty === true,
        install: options.install,
        git: options.git,
        reporter: spinnerReporter(),
      })

      console.log(chalk.gray(`📁 Location: ${result.projectPath}`))
      console.log(chalk.green('\n🎉 Project created successfully!'))
      console.log(chalk.cyan('\nNext steps:'))
      if (!result.isCurrentDir) console.log(chalk.white(`  ${cdCommand(projectName)}`))
      if (!result.installed) console.log(chalk.white('  bun install'))
      if (options.db === 'postgres') {
        console.log(chalk.white('  bun run db:up') + chalk.gray('   # Postgres in Docker, or set DATABASE_URL in .env'))
      }
      console.log(chalk.white('  bun run dev'))
      console.log(chalk.magenta('\nHappy coding with the divine Bun runtime! ⚡🔥'))
      console.log(chalk.gray('\nVisit http://localhost:3000 when ready!'))
    } catch (error) {
      if (error instanceof CreateProjectError) {
        console.log(chalk.red(`❌ ${error.message}`))
      } else {
        console.log(chalk.red('❌ Failed to create project'))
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
