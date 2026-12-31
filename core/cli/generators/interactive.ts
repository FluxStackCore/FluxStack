import type { CliCommand } from '../../plugins/types'
import { generatorRegistry } from './index'
import type { GeneratorContext, GeneratorOptions } from './types'
import { promptSystem } from './prompts'
import { buildLogger } from '@core/utils/build-logger'

export const interactiveGenerateCommand: CliCommand = {
  name: 'generate:interactive',
  description: 'Gera código perguntando o tipo, o nome e o modelo',
  usage: 'flux generate:interactive',
  aliases: ['gi', 'gen:i'],
  category: 'Desenvolvimento',
  examples: ['flux generate:interactive', 'flux gi'],
  handler: async (_args, _options, context) => {
    buildLogger.info('🎯 FluxStack: gerar código\n')

    // Select generator type
    const generators = generatorRegistry.getAll()
    const generatorChoices = generators.map((gen) => ({
      name: `${gen.name} - ${gen.description}`,
      value: gen.name,
    }))

    const selectedType = (await promptSystem.select('O que você quer gerar?', generatorChoices)) as string

    const generator = generatorRegistry.get(selectedType)
    if (!generator) {
      buildLogger.error(`Não há gerador para ${selectedType}`)
      return
    }

    // Get name
    const name = await promptSystem.input(`Nome do ${selectedType}:`, undefined, (value) => {
      if (!value.trim()) {
        return 'Informe um nome'
      }
      if (!/^[a-zA-Z][a-zA-Z0-9_-]*$/.test(value)) {
        return 'O nome começa com uma letra e só tem letras, números, hífens e sublinhados'
      }
      return true
    })

    // Get template variant (if applicable)
    let template: string | undefined
    if (selectedType === 'controller') {
      template = (await promptSystem.select('Modelo do controller:', [
        { name: 'CRUD - CRUD completo, com validação', value: 'crud' },
        { name: 'Minimal - Só a estrutura', value: 'minimal' },
      ])) as string | undefined
    } else if (selectedType === 'component') {
      template = (await promptSystem.select('Modelo do componente:', [
        { name: 'Basic - Componente simples', value: 'basic' },
        { name: 'Functional - Componente com hooks', value: 'functional' },
        { name: 'Page - O nome do arquivo vira a rota', value: 'page' },
        { name: 'Form - Formulário com validação', value: 'form' },
        { name: 'Full - Componente com um teste', value: 'full' },
      ])) as string | undefined
    } else if (selectedType === 'service') {
      template = (await promptSystem.select('Modelo do service:', [
        { name: 'CRUD - Service completo, com repositório', value: 'crud' },
        { name: 'Repository - Service com repositório', value: 'repository' },
        { name: 'Minimal - Só a estrutura', value: 'minimal' },
      ])) as string | undefined
    } else if (selectedType === 'route') {
      template = (await promptSystem.select('Modelo da rota:', [
        { name: 'CRUD - Rotas REST completas', value: 'crud' },
        { name: 'Minimal - Só uma rota', value: 'minimal' },
      ])) as string | undefined
    }

    // Confirm overwrite if files exist
    const force = await promptSystem.confirm('Sobrescrever os arquivos que já existirem?', false)

    // Show dry run first
    buildLogger.info('\n📋 Arquivos que serão gerados:\n')

    const generatorContext: GeneratorContext = {
      workingDir: context.workingDir,
      config: context.config,
      logger: context.logger,
      utils: context.utils,
    }

    const generatorOptions: GeneratorOptions = {
      name,
      template,
      force,
      dryRun: true,
    }

    try {
      await generator.generate(generatorContext, generatorOptions)

      const proceed = await promptSystem.confirm('\nGerar?', true)

      if (!proceed) {
        buildLogger.warn('Cancelado: nada foi gerado')
        return
      }

      // Generate for real
      generatorOptions.dryRun = false
      await generator.generate(generatorContext, generatorOptions)

      buildLogger.success(`Gerado: ${selectedType} ${name}`)
    } catch (error) {
      buildLogger.error(
        `Não foi possível gerar ${selectedType}: ${error instanceof Error ? error.message : String(error)}`,
      )
      throw error
    }
  },
}
