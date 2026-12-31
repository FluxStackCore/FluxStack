import type { CliCommand } from '../../plugins/types'
import { ControllerGenerator } from './controller'
import { RouteGenerator } from './route'
import { ComponentGenerator } from './component'
import { ServiceGenerator } from './service'
import { PluginGenerator } from './plugin'
import type { GeneratorContext, GeneratorOptions } from './types'
import { buildLogger } from '@core/utils/build-logger'

export interface Generator {
  name: string
  description: string
  /** Valores aceitos em `--template`; o primeiro é o padrão. */
  templates: readonly string[]
  generate(context: GeneratorContext, options: GeneratorOptions): Promise<void>
}

export class GeneratorRegistry {
  private generators = new Map<string, Generator>()

  constructor() {
    this.registerBuiltInGenerators()
  }

  private registerBuiltInGenerators() {
    this.register(new ControllerGenerator())
    this.register(new RouteGenerator())
    this.register(new ComponentGenerator())
    this.register(new ServiceGenerator())
    this.register(new PluginGenerator())
  }

  register(generator: Generator): void {
    this.generators.set(generator.name, generator)
  }

  get(name: string): Generator | undefined {
    return this.generators.get(name)
  }

  getAll(): Generator[] {
    return Array.from(this.generators.values())
  }

  has(name: string): boolean {
    return this.generators.has(name)
  }
}

export const generatorRegistry = new GeneratorRegistry()

// Export additional commands
export { interactiveGenerateCommand } from './interactive'

// CLI command for code generation
export const generateCommand: CliCommand = {
  name: 'generate',
  description: 'Gera código a partir de modelos (`component` é React comum; para um Live Component, make:live)',
  usage: 'flux generate <tipo> <nome> [opções]',
  aliases: ['g', 'gen'],
  category: 'Desenvolvimento',
  examples: [
    'flux generate controller user',
    'flux generate component UserCard',
    'flux generate service auth',
    'flux generate route product',
    'flux generate plugin meu-plugin',
  ],
  arguments: [
    {
      name: 'type',
      description: 'Tipo de código a gerar',
      required: true,
      type: 'string',
      choices: ['controller', 'route', 'component', 'service', 'plugin'],
    },
    {
      name: 'name',
      description: 'Nome do que será gerado',
      required: true,
      type: 'string',
    },
  ],
  options: [
    {
      name: 'template',
      short: 't',
      description: 'Modelo a usar',
      type: 'string',
    },
    {
      name: 'force',
      short: 'f',
      description: 'Sobrescreve os arquivos que já existem',
      type: 'boolean',
      default: false,
    },
    {
      name: 'dry-run',
      description: 'Mostra o que seria gerado, sem criar arquivos',
      type: 'boolean',
      default: false,
    },
  ],
  handler: async (args, options, context) => {
    const type = args[0] as string
    const name = args[1] as string

    const generator = generatorRegistry.get(type)
    if (!generator) {
      const types = generatorRegistry.getAll().map((gen) => gen.name)
      throw new Error(`Tipo desconhecido: ${type}. Os que existem: ${types.join(', ')}`)
    }

    const { template } = options
    if (typeof template === 'string' && !generator.templates.includes(template)) {
      throw new Error(`--template de ${type} aceita: ${generator.templates.join(', ')}`)
    }

    const generatorContext: GeneratorContext = {
      workingDir: context.workingDir,
      config: context.config,
      logger: context.logger,
      utils: context.utils,
    }

    const generatorOptions: GeneratorOptions = {
      name,
      template: options.template as string | undefined,
      force: options.force as boolean | undefined,
      dryRun: options['dry-run'] as boolean | undefined,
    }

    await generator.generate(generatorContext, generatorOptions)
    if (!options['dry-run']) buildLogger.success(`Gerado: ${type} ${name}`)
  },
}
