/**
 * FluxStack CLI - Make Plugin Command
 * Create a new FluxStack plugin
 */

import type { CLICommand } from '../command-registry'

export const makePluginCommand: CLICommand = {
  name: 'make:plugin',
  description: 'Create a new FluxStack plugin',
  category: 'Plugins',
  usage: 'flux make:plugin <name> [options]',
  aliases: ['create:plugin'],
  examples: [
    'flux make:plugin my-plugin              # Create basic plugin',
    'flux make:plugin my-plugin --template full    # Create full plugin with server/client',
    'flux make:plugin auth --template server       # Create server-only plugin',
  ],
  arguments: [
    {
      name: 'name',
      description: 'Name of the plugin to create',
      required: true,
      type: 'string',
    },
  ],
  options: [
    {
      name: 'template',
      short: 't',
      description: 'Plugin template to use',
      type: 'string',
      choices: ['basic', 'full', 'server', 'client'],
      default: 'basic',
    },
    {
      name: 'description',
      short: 'd',
      description: 'Plugin description',
      type: 'string',
      default: 'A FluxStack plugin',
    },
    {
      name: 'force',
      short: 'f',
      description: 'Overwrite existing plugin',
      type: 'boolean',
      default: false,
    },
  ],
  handler: async (args, options, context) => {
    const name = args[0] as string

    // Use the plugin generator
    const { generatorRegistry } = await import('../generators/index')
    const pluginGenerator = generatorRegistry.get('plugin')

    if (!pluginGenerator) throw new Error('Plugin generator not found')

    const generatorContext = {
      workingDir: context.workingDir,
      config: context.config,
      logger: context.logger,
      utils: context.utils,
    }

    const generatorOptions = {
      name,
      template: options.template as string | undefined,
      force: options.force as boolean | undefined,
      dryRun: false,
      description: options.description as string | undefined,
    }

    await pluginGenerator.generate(generatorContext, generatorOptions)
  },
}
