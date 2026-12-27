/**
 * FluxStack CLI - Plugin List Command
 * List all plugins (installed, whitelisted, project)
 */

import { Command } from 'commander'
import { readFileSync, existsSync, readdirSync } from 'fs'
import { join } from 'path'
import { buildLogger } from '@core/utils/build-logger'

export function createPluginListCommand(): Command {
  const command = new Command('plugin:list')
    .description('List all plugins (installed, whitelisted, and from plugins/)')
    .option('--installed', 'Show only installed NPM plugins')
    .option('--whitelisted', 'Show only whitelisted plugins')
    .option('--json', 'Output as JSON')
    .action(async (options: { installed?: boolean; whitelisted?: boolean; json?: boolean }) => {
      try {
        const info = getPluginInfo()

        if (options.json) {
          // Direto no stdout: o prefixo do logger deixaria o JSON inválido
          process.stdout.write(`${JSON.stringify(info, null, 2)}\n`)
          return
        }

        buildLogger.info('')
        buildLogger.info('🔌 FluxStack Plugin Status')
        buildLogger.info('')

        // Whitelisted plugins
        if (!options.installed) {
          buildLogger.info('🛡️  Whitelisted NPM Plugins:')
          if (info.whitelisted.length === 0) {
            buildLogger.info('   (none)')
          } else {
            info.whitelisted.forEach((plugin) => {
              const isInstalled = info.installed.includes(plugin)
              const status = isInstalled ? '✓ installed' : '⚠ not installed'
              buildLogger.info(`   • ${plugin} ${status}`)
            })
          }
          buildLogger.info('')
        }

        // Installed NPM plugins
        if (!options.whitelisted) {
          buildLogger.info('📦 Installed NPM Plugins:')
          if (info.installed.length === 0) {
            buildLogger.info('   (none)')
          } else {
            info.installed.forEach((plugin) => {
              const status = info.whitelisted.includes(plugin) ? '✓ whitelisted' : '✗ not whitelisted'
              buildLogger.info(`   • ${plugin} ${status}`)
            })
          }
          buildLogger.info('')
        }

        // Project plugins (from plugins/ directory)
        buildLogger.info('📁 Project Plugins (plugins/):')
        if (info.projectPlugins.length === 0) {
          buildLogger.info('   (none found)')
        } else {
          info.projectPlugins.forEach((plugin) => {
            buildLogger.info(`   • ${plugin}`)
          })
        }
        buildLogger.info('')

        // Summary
        buildLogger.info('📊 Summary:')
        buildLogger.info(`   Total NPM plugins installed: ${info.installed.length}`)
        buildLogger.info(`   Total NPM plugins whitelisted: ${info.whitelisted.length}`)
        buildLogger.info(`   Total project plugins: ${info.projectPlugins.length}`)

        buildLogger.info('')

        // Help
        buildLogger.info('💡 A plugin only runs after you import it and call .use() in app/server/index.ts.')
        if (info.installed.some((plugin) => !info.whitelisted.includes(plugin))) {
          buildLogger.info('   If the boot fails with PLUGIN_NOT_WHITELISTED: bun run cli plugin:add <plugin-name>')
        }
        buildLogger.info('')
      } catch (error) {
        buildLogger.error('')
        buildLogger.error('❌ Failed to list plugins:')
        buildLogger.error(error instanceof Error ? error.message : String(error))
        process.exit(1)
      }
    })

  return command
}

interface PluginInfo {
  whitelisted: string[]
  installed: string[]
  projectPlugins: string[]
}

/**
 * Get plugin information from package.json and .env
 */
function getPluginInfo(): PluginInfo {
  const info: PluginInfo = {
    whitelisted: [],
    installed: [],
    projectPlugins: [],
  }

  // Read .env for configuration
  const envPath = join(process.cwd(), '.env')
  if (existsSync(envPath)) {
    const envContent = readFileSync(envPath, 'utf-8')

    // Get whitelisted plugins
    const whitelistMatch = envContent.match(/^PLUGINS_ALLOWED=(.*)$/m)
    if (whitelistMatch) {
      info.whitelisted = (whitelistMatch[1] ?? '')
        .split(',')
        .map((p) => p.trim())
        .filter((p) => p.length > 0)
    }
  }

  // Read package.json for installed plugins
  const packageJsonPath = join(process.cwd(), 'package.json')
  if (existsSync(packageJsonPath)) {
    const packageJson = JSON.parse(readFileSync(packageJsonPath, 'utf-8'))
    const allDeps = {
      ...packageJson.dependencies,
      ...packageJson.devDependencies,
    }

    // Find FluxStack plugins
    const pluginPatterns = [/^fluxstack-plugin-/, /^fplugin-/, /^@fluxstack\/plugin-/, /^@fplugin\//]

    // O plugin-kit é a biblioteca para escrever plugins, não um plugin.
    info.installed = Object.keys(allDeps).filter(
      (name) => name !== '@fluxstack/plugin-kit' && pluginPatterns.some((pattern) => pattern.test(name)),
    )
  }

  // Scan plugins/ directory for project plugins
  const pluginsDir = join(process.cwd(), 'plugins')
  if (existsSync(pluginsDir)) {
    try {
      info.projectPlugins = readdirSync(pluginsDir, { withFileTypes: true })
        .filter((entry) => entry.isDirectory())
        .map((entry) => entry.name)
    } catch {
      // Ignore errors reading directory
    }
  }

  return info
}
