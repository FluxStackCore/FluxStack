/**
 * FluxStack CLI - Make Plugin Command
 * Create a new FluxStack plugin
 */

import type { CLICommand } from '../command-registry'

export const makePluginCommand: CLICommand = {
  name: 'make:plugin',
  description: 'Cria um plugin do FluxStack',
  category: 'Plugins',
  usage: 'flux make:plugin <nome> [opções]',
  aliases: ['create:plugin'],
  examples: [
    'flux make:plugin meu-plugin              # Plugin básico',
    'flux make:plugin meu-plugin --template full   # Com código de servidor e de navegador',
    'flux make:plugin auth --template server       # Só de servidor',
  ],
  arguments: [
    {
      name: 'name',
      description: 'Nome do plugin',
      required: true,
      type: 'string',
    },
  ],
  options: [
    {
      name: 'template',
      short: 't',
      description: 'Modelo do plugin',
      type: 'string',
      choices: ['basic', 'full', 'server', 'client'],
      default: 'basic',
    },
    {
      name: 'description',
      short: 'd',
      description: 'Descrição do plugin',
      type: 'string',
      default: 'Um plugin do FluxStack',
    },
    {
      name: 'force',
      short: 'f',
      description: 'Sobrescreve o plugin que já existe',
      type: 'boolean',
      default: false,
    },
  ],
  handler: async (args, options, context) => {
    const name = args[0] as string

    // Use the plugin generator
    const { generatorRegistry } = await import('../generators/index')
    const pluginGenerator = generatorRegistry.get('plugin')

    if (!pluginGenerator) throw new Error('O gerador de plugins não foi encontrado')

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
