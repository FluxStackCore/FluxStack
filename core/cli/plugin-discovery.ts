import { existsSync } from 'fs'
import { join } from 'path'
import type { FluxStack } from '../plugins/types'
import { cliRegistry } from './command-registry'
import { logger } from '../utils/logger/index'

export class CliPluginDiscovery {
  private loadedPlugins = new Set<string>()

  async discoverAndRegisterCommands(): Promise<void> {
    // 1. Load built-in plugins with CLI commands
    await this.loadBuiltInPlugins()

    // 2. Load local plugins from project
    await this.loadLocalPlugins()
  }

  private async loadBuiltInPlugins(): Promise<void> {
    const builtInPluginsDir = join(import.meta.dirname, '../plugins/built-in')

    if (!existsSync(builtInPluginsDir)) {
      return
    }

    try {
      const fs = await import('fs')
      const potentialPlugins = fs
        .readdirSync(builtInPluginsDir, { withFileTypes: true })
        .filter((entry) => entry.isDirectory())
        .map((entry) => entry.name)

      for (const pluginName of potentialPlugins) {
        try {
          const pluginPath = join(builtInPluginsDir, pluginName, 'index.ts')
          if (existsSync(pluginPath)) {
            const pluginModule = await import(pluginPath)

            if (pluginModule.commands) {
              for (const command of pluginModule.commands) {
                cliRegistry.register(command)
              }
              this.loadedPlugins.add(pluginName)
              logger.debug(`${pluginModule.commands.length} comandos registrados do plugin embutido ${pluginName}`)
            }
          }
        } catch (error) {
          logger.debug(`Não foi possível carregar o plugin embutido ${pluginName}:`, error)
        }
      }
    } catch (error) {
      logger.debug('Não foi possível ler os plugins embutidos:', error)
    }
  }

  // Métodos removidos - não carregamos mais plugins do node_modules
  // private async loadExternalPlugins(): Promise<void> { ... }
  // private async loadExternalPlugin(packageName: string): Promise<void> { ... }

  private async loadLocalPlugins(): Promise<void> {
    const localPluginsDir = join(process.cwd(), 'plugins')

    if (!existsSync(localPluginsDir)) {
      return
    }

    try {
      const fs = await import('fs')
      const entries = fs.readdirSync(localPluginsDir, { withFileTypes: true })

      for (const entry of entries) {
        // Buscar arquivos .ts/.js diretamente
        if (entry.isFile() && (entry.name.endsWith('.ts') || entry.name.endsWith('.js'))) {
          const pluginPath = join(localPluginsDir, entry.name)

          try {
            const pluginModule = await import(pluginPath)
            const plugin =
              pluginModule.default ||
              (Object.values(pluginModule).find(
                (exp: unknown) =>
                  exp &&
                  typeof exp === 'object' &&
                  (exp as Record<string, unknown>).name &&
                  (exp as Record<string, unknown>).commands,
              ) as Plugin)

            if (plugin?.commands) {
              this.registerPluginCommands(plugin)
            }
          } catch (error) {
            logger.debug(`Não foi possível carregar o plugin ${entry.name}:`, error)
          }
        }

        // Buscar em subdiretórios (plugins/nome-plugin/index.ts)
        if (entry.isDirectory()) {
          const pluginIndexPath = join(localPluginsDir, entry.name, 'index.ts')

          if (existsSync(pluginIndexPath)) {
            try {
              const pluginModule = await import(pluginIndexPath)
              const plugin =
                pluginModule.default ||
                (Object.values(pluginModule).find(
                  (exp: unknown) =>
                    exp &&
                    typeof exp === 'object' &&
                    (exp as Record<string, unknown>).name &&
                    (exp as Record<string, unknown>).commands,
                ) as Plugin)

              if (plugin?.commands) {
                this.registerPluginCommands(plugin)
              }
            } catch (error) {
              logger.debug(`Não foi possível carregar o plugin ${entry.name}:`, error)
            }
          }
        }
      }
    } catch (error) {
      logger.debug('Não foi possível ler a pasta de plugins:', error)
    }
  }

  private registerPluginCommands(plugin: FluxStack.Plugin): void {
    if (!plugin.commands || this.loadedPlugins.has(plugin.name)) {
      return
    }

    try {
      for (const command of plugin.commands) {
        // Prefix command with plugin name to avoid conflicts
        const prefixedCommand = {
          ...command,
          name: `${plugin.name}:${command.name}`,
          category: command.category || `Plugin: ${plugin.name}`,
          ...(command.aliases ? { aliases: command.aliases.map((alias) => `${plugin.name}:${alias}`) } : {}),
        }

        cliRegistry.register(prefixedCommand)

        // Also register without prefix if no conflict exists
        if (!cliRegistry.has(command.name)) {
          cliRegistry.register({
            ...command,
            category: command.category || `Plugin: ${plugin.name}`,
          })
        }
      }

      this.loadedPlugins.add(plugin.name)
      logger.debug(`${plugin.commands.length} comandos registrados do plugin ${plugin.name}`)
    } catch (error) {
      logger.error(`Não foi possível registrar os comandos do plugin ${plugin.name}:`, error)
    }
  }

  getLoadedPlugins(): string[] {
    return Array.from(this.loadedPlugins)
  }
}

export const pluginDiscovery = new CliPluginDiscovery()
