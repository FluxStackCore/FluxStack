/**
 * FluxStack CLI - Help Command
 * Display help information for commands
 */

import type { CLICommand } from '../command-registry'
import { cliRegistry } from '../command-registry'

export const helpCommand: CLICommand = {
  name: 'help',
  description: 'Mostra a ajuda',
  category: 'Geral',
  aliases: ['h', '--help', '-h'],
  arguments: [
    {
      name: 'command',
      description: 'Comando sobre o qual mostrar a ajuda',
      required: false,
    },
  ],
  handler: async (args, _options, _context) => {
    if (args[0]) {
      const targetCommand = cliRegistry.get(args[0] as string)
      if (targetCommand) {
        cliRegistry.showCommandHelp(targetCommand)
      } else {
        const removed = cliRegistry.removedMessage(String(args[0]))
        if (removed) throw new Error(removed)
        cliRegistry.showHelp()
        throw new Error(`Comando desconhecido: ${args[0]}`)
      }
    } else {
      cliRegistry.showHelp()
    }
  },
}
