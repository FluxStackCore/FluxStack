/**
 * FluxStack CLI - Plugin Add Command
 * Safely install and whitelist NPM plugins
 */

import { Command } from 'commander'
import { readFileSync, writeFileSync, existsSync } from 'fs'
import { join } from 'path'
import { $ } from 'bun'
import { buildLogger } from '@core/utils/build-logger'
import { advisoriesFor } from '../security-notice'
import { allowPlugin } from './plugin-env'
import { requireTerminal, saidYes, shellReason } from './shell'

interface PluginAddOptions {
  skipAudit?: boolean
  skipConfirmation?: boolean
}

export function createPluginAddCommand(): Command {
  const command = new Command('plugin:add')
    .description('Instala um plugin do npm e o libera em PLUGINS_ALLOWED')
    .argument('<plugin-name>', 'Nome do plugin a instalar (por exemplo, fluxstack-plugin-auth)')
    .option('--skip-audit', 'Não procura falhas de segurança conhecidas')
    .option('--skip-confirmation', 'Não pede confirmação')
    .action(async (pluginName: string, options: PluginAddOptions) => {
      buildLogger.info('')
      buildLogger.info('🔌 FluxStack: instalar plugin')
      buildLogger.info('')

      try {
        // 1. Validate plugin name
        if (!isValidPluginName(pluginName)) {
          buildLogger.error(`❌ Nome de plugin inválido: ${pluginName}`)
          buildLogger.info('')
          buildLogger.info('📝 Nomes aceitos:')
          buildLogger.info('  - fluxstack-plugin-*')
          buildLogger.info('  - fplugin-*')
          buildLogger.info('  - @fluxstack/plugin-*')
          buildLogger.info('  - @fplugin/*')
          buildLogger.info('  - @org/fluxstack-plugin-*')
          buildLogger.info('  - @org/fplugin-*')
          process.exit(1)
        }

        // 2. Check if plugin already installed
        const packageJsonPath = join(process.cwd(), 'package.json')
        if (!existsSync(packageJsonPath)) {
          buildLogger.error('❌ Não há package.json nesta pasta')
          process.exit(1)
        }

        const packageJson = JSON.parse(readFileSync(packageJsonPath, 'utf-8'))
        const isAlreadyInstalled = packageJson.dependencies?.[pluginName] || packageJson.devDependencies?.[pluginName]

        if (isAlreadyInstalled && !options.skipConfirmation) {
          buildLogger.warn(`⚠️  O plugin ${pluginName} já está instalado`)
          buildLogger.warn('   Só PLUGINS_ALLOWED será atualizado')
          buildLogger.info('')
        }

        // 3. Audit plugin (unless skipped)
        if (!options.skipAudit && !isAlreadyInstalled) {
          buildLogger.info('🔍 Procurando falhas de segurança conhecidas...')
          buildLogger.info('')

          try {
            const version = (await $`bun pm view ${pluginName} version`.quiet().text()).trim()
            const about = (await $`bun pm view ${pluginName} description`.quiet().nothrow().text()).trim()
            buildLogger.info(`${pluginName} ${version}${about ? `: ${about}` : ''}`)
            const known = await advisoriesFor(pluginName, version)
            if (known.length === 0) buildLogger.success('Nenhuma falha conhecida nesta versão')
            for (const { severity, title, url } of known) buildLogger.warn(`⚠️  ${severity}: ${title} (${url})`)
          } catch (error) {
            buildLogger.warn(`⚠️  Não foi possível conferir o plugin: ${shellReason(error)}`)
          }
        }

        // 4. Confirmation prompt (unless skipped)
        if (!options.skipConfirmation) {
          buildLogger.warn('')
          buildLogger.warn('⚠️  Atenção:')
          buildLogger.warn('   Um plugin do npm pode rodar qualquer código')
          buildLogger.warn('   Instale só plugins de quem você confia')
          buildLogger.info('')

          requireTerminal()
          const answer = prompt('Continuar com a instalação? (sim/não): ')
          if (!saidYes(answer)) {
            buildLogger.error('❌ Instalação cancelada')
            process.exit(0)
          }
        }

        // 5. Install plugin
        if (!isAlreadyInstalled) {
          buildLogger.info('')
          buildLogger.info(`📦 Instalando ${pluginName}...`)
          buildLogger.info('')
          await $`bun add ${pluginName}`.quiet()
          buildLogger.success('✅ Plugin instalado')
        }

        // 6. Update .env file
        buildLogger.info('')
        buildLogger.info('🔧 Atualizando a configuração...')
        buildLogger.info('')
        updateEnvFile(pluginName)

        // 7. Success message
        buildLogger.success('')
        buildLogger.success('✅ Plugin pronto!')
        buildLogger.info('')
        buildLogger.info('📋 O que foi feito:')
        if (!isAlreadyInstalled) {
          buildLogger.info(`   • ${pluginName} instalado`)
        }
        buildLogger.info(`   • ${pluginName} liberado em PLUGINS_ALLOWED`)

        buildLogger.info('')
        buildLogger.info('🚀 Próximos passos:')
        buildLogger.info('   1. Importe o plugin em app/server/index.ts e registre com .use()')
        buildLogger.info('      (o README do plugin diz o nome exportado)')
        buildLogger.info('   2. Reinicie o servidor: bun run dev')
      } catch (error) {
        buildLogger.error('')
        buildLogger.error('❌ Não foi possível instalar o plugin:')
        buildLogger.error(shellReason(error))
        process.exit(1)
      }
    })

  return command
}

/**
 * Validate plugin name against FluxStack naming conventions
 */
function isValidPluginName(name: string): boolean {
  const patterns = [
    /^fluxstack-plugin-/,
    /^fplugin-/,
    /^@fluxstack\/plugin-/,
    /^@fplugin\//,
    /^@[\w-]+\/fluxstack-plugin-/,
    /^@[\w-]+\/fplugin-/,
  ]

  return patterns.some((pattern) => pattern.test(name))
}

function updateEnvFile(pluginName: string): void {
  const envPath = join(process.cwd(), '.env')
  if (!existsSync(envPath)) buildLogger.warn('⚠️  Não há .env: criando...')

  const env = existsSync(envPath) ? readFileSync(envPath, 'utf-8') : ''
  const updated = allowPlugin(env, pluginName)
  if (updated === env) {
    buildLogger.info(`   • ${pluginName} já estava em PLUGINS_ALLOWED`)
    return
  }
  writeFileSync(envPath, updated, 'utf-8')
  buildLogger.info(`   • ${pluginName} acrescentado a PLUGINS_ALLOWED`)
}
