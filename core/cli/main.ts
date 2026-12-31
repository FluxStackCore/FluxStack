/**
 * FluxStack CLI
 * Modular command structure with each command in its own file
 */

import { cliRegistry } from './command-registry'
import { pluginDiscovery } from './plugin-discovery'
import { generateCommand, interactiveGenerateCommand } from './generators/index'
import { buildLogger } from '@core/utils/build-logger'

// Import modular commands
import { builtInCommands } from './commands'

const command = process.argv[2]
// Os comandos plugin:* são do Commander e leem as opções daqui (`passOptions`).
const args = process.argv.slice(3)

// Register built-in commands
async function registerBuiltInCommands() {
  // Register modular commands from commands/
  for (const cmd of builtInCommands) {
    cliRegistry.register(cmd)
  }

  // Register generate commands (still in generators/)
  cliRegistry.register(generateCommand)
  cliRegistry.register(interactiveGenerateCommand)

  // Register plugin commands that use Commander.js (dynamic imports)
  cliRegistry.register({
    name: 'plugin:add',
    description: 'Instala um plugin do npm e o libera em PLUGINS_ALLOWED',
    category: 'Plugins',
    passOptions: true,
    arguments: [
      {
        name: 'plugin-name',
        description: 'Nome do plugin a instalar (por exemplo, fluxstack-plugin-auth)',
        required: true,
      },
    ],
    options: [
      {
        name: 'skip-audit',
        description: 'Não procura falhas de segurança conhecidas',
        type: 'boolean',
      },
      {
        name: 'skip-confirmation',
        description: 'Não pede confirmação',
        type: 'boolean',
      },
    ],
    handler: async () => {
      const { createPluginAddCommand } = await import('./commands/plugin-add')
      const cmd = createPluginAddCommand()
      await cmd.parseAsync(args, { from: 'user' })
    },
  })

  cliRegistry.register({
    name: 'plugin:remove',
    description: 'Tira o plugin de PLUGINS_ALLOWED e o desinstala',
    category: 'Plugins',
    passOptions: true,
    aliases: ['plugin:rm'],
    arguments: [
      {
        name: 'plugin-name',
        description: 'Nome do plugin a remover',
        required: true,
      },
    ],
    options: [
      {
        name: 'skip-confirmation',
        description: 'Não pede confirmação',
        type: 'boolean',
      },
      {
        name: 'keep-installed',
        description: 'Mantém o plugin instalado: só o tira de PLUGINS_ALLOWED',
        type: 'boolean',
      },
    ],
    handler: async () => {
      const { createPluginRemoveCommand } = await import('./commands/plugin-remove')
      const cmd = createPluginRemoveCommand()
      await cmd.parseAsync(args, { from: 'user' })
    },
  })

  cliRegistry.register({
    name: 'plugin:list',
    description: 'Lista os plugins: instalados, liberados e os da pasta plugins/',
    category: 'Plugins',
    passOptions: true,
    aliases: ['plugin:ls'],
    options: [
      {
        name: 'installed',
        description: 'Só os plugins do npm instalados',
        type: 'boolean',
      },
      {
        name: 'whitelisted',
        description: 'Só os plugins liberados',
        type: 'boolean',
      },
      {
        name: 'json',
        description: 'Saída em JSON',
        type: 'boolean',
      },
    ],
    handler: async () => {
      const { createPluginListCommand } = await import('./commands/plugin-list')
      const cmd = createPluginListCommand()
      await cmd.parseAsync(args, { from: 'user' })
    },
  })

  cliRegistry.register({
    name: 'plugin:deps',
    description: 'Gerenciar dependências de plugins',
    category: 'Plugins',
    passOptions: true,
    handler: async () => {
      if (args.length === 0) {
        buildLogger.info(`
⚡ FluxStack: dependências dos plugins

Uso:
  flux plugin:deps install     Instala as dependências dos plugins
  flux plugin:deps list        Lista as dependências dos plugins
  flux plugin:deps check       Procura conflitos entre elas

Exemplos:
  flux plugin:deps install --dry-run          # Mostra o que seria instalado
  flux plugin:deps list --plugin meu-plugin   # Só as de um plugin
  flux plugin:deps check                      # Procura conflitos
        `)
        return
      }

      const subcommand = args[0]
      const subArgs = args.slice(1)

      const { createPluginDepsCommand } = await import('./commands/plugin-deps')
      const cmd = createPluginDepsCommand()

      switch (subcommand) {
        case 'install': {
          const installCmd = cmd.commands.find((c) => c.name() === 'install')
          if (installCmd) {
            await installCmd.parseAsync(subArgs, { from: 'user' })
          }
          break
        }
        case 'list': {
          const listCmd = cmd.commands.find((c) => c.name() === 'list')
          if (listCmd) {
            await listCmd.parseAsync(subArgs, { from: 'user' })
          }
          break
        }
        case 'check': {
          const checkCmd = cmd.commands.find((c) => c.name() === 'check')
          if (checkCmd) {
            await checkCmd.parseAsync(subArgs, { from: 'user' })
          }
          break
        }
        default:
          buildLogger.error(`❌ Subcomando desconhecido: ${subcommand}`)
          buildLogger.error('Subcomandos: install, list, check')
          process.exitCode = 1
      }
    },
  })

  // Discover and register plugin-provided commands
  try {
    await pluginDiscovery.discoverAndRegisterCommands()
  } catch {
    // Plugin command discovery is optional
    // console.warn('Failed to discover plugin commands:', error)
  }
}

// Initialize and run CLI
async function main() {
  await registerBuiltInCommands()
  // Sem subcomando, mostra a ajuda (antes caía em "Unknown command: undefined" + ajuda)
  const code = await cliRegistry.execute(command ?? 'help', args)
  if (code !== 0) process.exitCode = code
}

main().catch((error) => {
  buildLogger.error('Erro na linha de comando:', error)
  process.exit(1)
})
