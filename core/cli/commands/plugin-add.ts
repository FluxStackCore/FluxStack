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
import { requireTerminal, shellReason } from './shell'

interface PluginAddOptions {
  skipAudit?: boolean
  skipConfirmation?: boolean
}

export function createPluginAddCommand(): Command {
  const command = new Command('plugin:add')
    .description('Install and whitelist an NPM plugin securely')
    .argument('<plugin-name>', 'Name of the plugin to install (e.g., fluxstack-plugin-auth)')
    .option('--skip-audit', 'Skip the check for known vulnerabilities')
    .option('--skip-confirmation', 'Skip confirmation prompt')
    .action(async (pluginName: string, options: PluginAddOptions) => {
      buildLogger.info('')
      buildLogger.info('🔌 FluxStack Plugin Installer')
      buildLogger.info('')

      try {
        // 1. Validate plugin name
        if (!isValidPluginName(pluginName)) {
          buildLogger.error(`❌ Invalid plugin name: ${pluginName}`)
          buildLogger.info('')
          buildLogger.info('📝 Valid plugin names:')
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
          buildLogger.error('❌ package.json not found')
          process.exit(1)
        }

        const packageJson = JSON.parse(readFileSync(packageJsonPath, 'utf-8'))
        const isAlreadyInstalled = packageJson.dependencies?.[pluginName] || packageJson.devDependencies?.[pluginName]

        if (isAlreadyInstalled && !options.skipConfirmation) {
          buildLogger.warn(`⚠️  Plugin ${pluginName} is already installed`)
          buildLogger.warn('   Will only update whitelist')
          buildLogger.info('')
        }

        // 3. Audit plugin (unless skipped)
        if (!options.skipAudit && !isAlreadyInstalled) {
          buildLogger.info('🔍 Auditing plugin security...')
          buildLogger.info('')

          try {
            const version = (await $`bun pm view ${pluginName} version`.quiet().text()).trim()
            const about = (await $`bun pm view ${pluginName} description`.quiet().nothrow().text()).trim()
            buildLogger.info(`${pluginName} ${version}${about ? `: ${about}` : ''}`)
            const known = await advisoriesFor(pluginName, version)
            if (known.length === 0) buildLogger.success('No known vulnerability in this version')
            for (const { severity, title, url } of known) buildLogger.warn(`⚠️  ${severity}: ${title} (${url})`)
          } catch (error) {
            buildLogger.warn(`⚠️  Could not audit plugin: ${shellReason(error)}`)
          }
        }

        // 4. Confirmation prompt (unless skipped)
        if (!options.skipConfirmation) {
          buildLogger.warn('')
          buildLogger.warn('⚠️  Security Warning:')
          buildLogger.warn('   NPM plugins can execute arbitrary code')
          buildLogger.warn('   Only install plugins from trusted sources')
          buildLogger.info('')

          requireTerminal()
          const answer = prompt('Continue with installation? (yes/no): ')
          if (answer?.toLowerCase() !== 'yes' && answer?.toLowerCase() !== 'y') {
            buildLogger.error('❌ Installation cancelled')
            process.exit(0)
          }
        }

        // 5. Install plugin
        if (!isAlreadyInstalled) {
          buildLogger.info('')
          buildLogger.info(`📦 Installing ${pluginName}...`)
          buildLogger.info('')
          await $`bun add ${pluginName}`.quiet()
          buildLogger.success('✅ Plugin installed successfully')
        }

        // 6. Update .env file
        buildLogger.info('')
        buildLogger.info('🔧 Updating configuration...')
        buildLogger.info('')
        updateEnvFile(pluginName)

        // 7. Success message
        buildLogger.success('')
        buildLogger.success('✅ Plugin setup complete!')
        buildLogger.info('')
        buildLogger.info('📋 What was done:')
        if (!isAlreadyInstalled) {
          buildLogger.info(`   • Installed ${pluginName}`)
        }
        buildLogger.info(`   • Added ${pluginName} to whitelist (PLUGINS_ALLOWED)`)

        buildLogger.info('')
        buildLogger.info('🚀 Next steps:')
        buildLogger.info('   1. Import the plugin in app/server/index.ts and register it with .use()')
        buildLogger.info('      (see the plugin README for the exported name)')
        buildLogger.info('   2. Restart your dev server: bun run dev')
      } catch (error) {
        buildLogger.error('')
        buildLogger.error('❌ Failed to install plugin:')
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
  if (!existsSync(envPath)) buildLogger.warn('⚠️  .env file not found, creating...')

  const env = existsSync(envPath) ? readFileSync(envPath, 'utf-8') : ''
  const updated = allowPlugin(env, pluginName)
  if (updated === env) {
    buildLogger.info(`   • ${pluginName} already in PLUGINS_ALLOWED`)
    return
  }
  writeFileSync(envPath, updated, 'utf-8')
  buildLogger.info(`   • Added ${pluginName} to PLUGINS_ALLOWED`)
}
