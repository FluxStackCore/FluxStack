/**
 * FluxStack CLI - Plugin Remove Command
 * Safely remove and un-whitelist NPM plugins
 */

import { Command } from 'commander'
import { readFileSync, writeFileSync, existsSync } from 'fs'
import { join } from 'path'
import { $ } from 'bun'
import { buildLogger } from '@core/utils/build-logger'
import { requireTerminal, saidYes, shellReason } from './shell'
import { filesUsing, SOURCE_DIRS } from './plugin-usage'

interface PluginRemoveOptions {
  skipConfirmation?: boolean
  keepInstalled?: boolean
}

export function createPluginRemoveCommand(): Command {
  const command = new Command('plugin:remove')
    .description('Tira o plugin de PLUGINS_ALLOWED e o desinstala')
    .argument('<plugin-name>', 'Nome do plugin a remover (por exemplo, fluxstack-plugin-auth)')
    .option('--skip-confirmation', 'Não pede confirmação')
    .option('--keep-installed', 'Mantém o plugin instalado: só o tira de PLUGINS_ALLOWED')
    .action(async (pluginName: string, options: PluginRemoveOptions) => {
      buildLogger.info('')
      buildLogger.info('🔌 FluxStack: remover plugin')
      buildLogger.info('')

      try {
        // 1. Check if plugin is installed
        const packageJsonPath = join(process.cwd(), 'package.json')
        if (!existsSync(packageJsonPath)) {
          buildLogger.error('❌ Não há package.json nesta pasta')
          process.exit(1)
        }

        const packageJson = JSON.parse(readFileSync(packageJsonPath, 'utf-8'))
        const isInstalled = packageJson.dependencies?.[pluginName] || packageJson.devDependencies?.[pluginName]

        if (!isInstalled && !options.keepInstalled) {
          buildLogger.warn(`⚠️  O plugin ${pluginName} não está instalado`)
          buildLogger.warn('   Ele só sai de PLUGINS_ALLOWED')
          buildLogger.info('')
        }

        // Desinstalar com um import de pé derrubaria o servidor, e até esta CLI se ele estiver em config/.
        const users = options.keepInstalled ? [] : SOURCE_DIRS.flatMap((dir) => filesUsing(pluginName, dir))
        if (users.length > 0) {
          buildLogger.error(`❌ ${pluginName} ainda é importado em:`)
          for (const file of users) buildLogger.info(`   • ${file}`)
          buildLogger.info('   Tire esses imports (e o .use() dele) e rode o comando de novo.')
          process.exit(1)
        }

        // 2. Confirmation prompt (unless skipped)
        if (!options.skipConfirmation) {
          const action = options.keepInstalled
            ? 'Ele sai de PLUGINS_ALLOWED'
            : 'Ele é desinstalado e sai de PLUGINS_ALLOWED'

          requireTerminal()
          const answer = prompt(`Remover ${pluginName}? ${action}. (sim/não): `)
          if (!saidYes(answer)) {
            buildLogger.error('❌ Remoção cancelada')
            process.exit(0)
          }
        }

        // 3. Remove from whitelist
        buildLogger.info('')
        buildLogger.info('🔧 Atualizando a configuração...')
        buildLogger.info('')
        const removed = removeFromWhitelist(pluginName)

        if (!removed) {
          buildLogger.warn(`⚠️  O plugin ${pluginName} não estava em PLUGINS_ALLOWED`)
        } else {
          buildLogger.info(`   • ${pluginName} tirado de PLUGINS_ALLOWED`)
        }

        // 4. Uninstall plugin (unless --keep-installed)
        if (!options.keepInstalled && isInstalled) {
          buildLogger.info('')
          buildLogger.info(`📦 Desinstalando ${pluginName}...`)
          buildLogger.info('')
          await $`bun remove ${pluginName}`.quiet()
          buildLogger.success('✅ Plugin desinstalado')
        }

        // 5. Success message
        buildLogger.success('')
        buildLogger.success('✅ Plugin removido!')
        buildLogger.info('')
        buildLogger.info('📋 O que foi feito:')
        buildLogger.info(`   • ${pluginName} tirado de PLUGINS_ALLOWED`)
        if (!options.keepInstalled && isInstalled) {
          buildLogger.info(`   • ${pluginName} desinstalado`)
        }

        buildLogger.info('')
        buildLogger.info('🚀 Próximos passos:')
        if (options.keepInstalled) buildLogger.info('   Tire o import e o .use() dele de app/server/index.ts')
        buildLogger.info('   Reinicie o servidor: bun run dev')
      } catch (error) {
        buildLogger.error('')
        buildLogger.error('❌ Não foi possível remover o plugin:')
        buildLogger.error(shellReason(error))
        process.exit(1)
      }
    })

  return command
}

/**
 * Remove plugin from whitelist in .env file
 */
function removeFromWhitelist(pluginName: string): boolean {
  const envPath = join(process.cwd(), '.env')

  if (!existsSync(envPath)) {
    return false
  }

  let envContent = readFileSync(envPath, 'utf-8')
  const allowedPluginsRegex = /^PLUGINS_ALLOWED=(.*)$/m
  const match = envContent.match(allowedPluginsRegex)

  if (!match) {
    return false
  }

  const currentPlugins = (match[1] ?? '')
    .split(',')
    .map((p) => p.trim())
    .filter((p) => p.length > 0)

  if (!currentPlugins.includes(pluginName)) {
    return false
  }

  const newPlugins = currentPlugins.filter((p) => p !== pluginName)
  envContent = envContent.replace(allowedPluginsRegex, `PLUGINS_ALLOWED=${newPlugins.join(',')}`)

  writeFileSync(envPath, envContent, 'utf-8')
  return true
}
