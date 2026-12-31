/** Dependências próprias dos plugins de `plugins/`: as do `package.json` de cada um. */
import { Command } from 'commander'
import { existsSync, readdirSync } from 'fs'
import { join } from 'path'
import { buildLogger } from '../../utils/build-logger'
import { logger } from '../../utils/logger/index'
import { PluginDependencyManager } from '@fluxstack/plugin-kit'

const DIR = 'plugins'

type PackageManager = 'npm' | 'yarn' | 'pnpm' | 'bun'

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

/** As pastas de `plugins/` que são um plugin. */
function localPlugins(): string[] {
  if (!existsSync(DIR)) return []
  return readdirSync(DIR, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .filter((name) => ['index.ts', 'index.js', 'package.json'].some((file) => existsSync(join(DIR, name, file))))
}

async function readDependencies(names = localPlugins(), packageManager: PackageManager = 'bun') {
  const manager = new PluginDependencyManager({ packageManager, logger })
  const resolutions = []
  for (const name of names) resolutions.push(await manager.resolvePluginDependencies(join(DIR, name)))
  return { manager, resolutions }
}

type Resolutions = Awaited<ReturnType<typeof readDependencies>>['resolutions']

/** Quantos plugins há e o que cada um pede. */
function printDependencies(resolutions: Resolutions): void {
  const asking = resolutions.filter(({ dependencies }) => dependencies.length > 0)
  const found = `${count(resolutions.length, 'plugin', 'plugins')} em ${DIR}/`
  buildLogger.info(asking.length > 0 ? `${found}:` : `${found}, nenhum com dependências próprias (package.json)`)
  for (const { plugin, dependencies } of asking) {
    buildLogger.info(`\n📦 ${plugin}`)
    for (const { name, version, type, optional } of dependencies) {
      buildLogger.info(`  ${name}@${version} (${type})${optional ? ' (opcional)' : ''}`)
    }
  }
}

function printConflicts(resolutions: Resolutions): void {
  const conflicts = resolutions.flatMap((resolution) => resolution.conflicts)
  if (conflicts.length === 0) buildLogger.success('Nenhum conflito de dependências encontrado')
  for (const conflict of conflicts) {
    buildLogger.warn(`${conflict.package}:`)
    for (const { plugin, version } of conflict.versions) buildLogger.info(`  ${plugin}: ${version}`)
    if (conflict.resolution) buildLogger.info(`  Resolução: ${conflict.resolution}`)
  }
}

export function createPluginDepsCommand(): Command {
  return new Command('plugin:deps')
    .description('Gerenciar dependências de plugins')
    .addCommand(
      new Command('install')
        .description('Instalar dependências de todos os plugins')
        .option('--dry-run', 'Mostrar o que seria instalado sem executar')
        .option('--package-manager <pm>', 'Gerenciador de pacotes (npm, yarn, pnpm, bun)', 'bun')
        .action(async (options: { dryRun?: boolean; packageManager: PackageManager }) => {
          const { manager, resolutions } = await readDependencies(undefined, options.packageManager)
          printDependencies(resolutions)
          const total = resolutions.reduce((sum, { dependencies }) => sum + dependencies.length, 0)
          if (total === 0) return
          if (options.dryRun) {
            buildLogger.info(`\n${count(total, 'dependência seria instalada', 'dependências seriam instaladas')}`)
            return
          }
          await manager.installPluginDependencies(resolutions)
          buildLogger.success(count(total, 'dependência conferida', 'dependências conferidas'))
        }),
    )
    .addCommand(
      new Command('list')
        .description('Listar dependências de plugins')
        .option('--plugin <name>', 'Mostrar apenas dependências de um plugin específico')
        .action(async ({ plugin }: { plugin?: string }) => {
          if (plugin && !localPlugins().includes(plugin)) {
            buildLogger.warn(`Não há ${DIR}/${plugin}`)
            return
          }
          printDependencies((await readDependencies(plugin ? [plugin] : undefined)).resolutions)
        }),
    )
    .addCommand(
      new Command('check')
        .description('Verificar conflitos de dependências')
        .action(async () => printConflicts((await readDependencies()).resolutions)),
    )
}
