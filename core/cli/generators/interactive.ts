import type { CliCommand } from '../../plugins/types'
import { generatorRegistry } from './index'
import type { GeneratorContext, GeneratorOptions } from './types'
import { promptSystem } from './prompts'
import { buildLogger } from '@core/utils/build-logger'

export const interactiveGenerateCommand: CliCommand = {
  name: 'generate:interactive',
  description: 'Generate code interactively with prompts',
  usage: 'flux generate:interactive',
  aliases: ['gi', 'gen:i'],
  category: 'Development',
  examples: ['flux generate:interactive', 'flux gi'],
  handler: async (_args, _options, context) => {
    buildLogger.info('🎯 FluxStack Interactive Code Generator\n')

    // Select generator type
    const generators = generatorRegistry.getAll()
    const generatorChoices = generators.map((gen) => ({
      name: `${gen.name} - ${gen.description}`,
      value: gen.name,
    }))

    const selectedType = (await promptSystem.select('What would you like to generate?', generatorChoices)) as string

    const generator = generatorRegistry.get(selectedType)
    if (!generator) {
      buildLogger.error(`Generator not found: ${selectedType}`)
      return
    }

    // Get name
    const name = await promptSystem.input(`Enter the ${selectedType} name:`, undefined, (value) => {
      if (!value.trim()) {
        return 'Name is required'
      }
      if (!/^[a-zA-Z][a-zA-Z0-9_-]*$/.test(value)) {
        return 'Name must start with a letter and contain only letters, numbers, hyphens, and underscores'
      }
      return true
    })

    // Get template variant (if applicable)
    let template: string | undefined
    if (selectedType === 'controller') {
      template = (await promptSystem.select('Choose controller template:', [
        { name: 'CRUD - Full CRUD operations with validation', value: 'crud' },
        { name: 'Minimal - Basic structure only', value: 'minimal' },
      ])) as string | undefined
    } else if (selectedType === 'component') {
      template = (await promptSystem.select('Choose component template:', [
        { name: 'Basic - Simple component', value: 'basic' },
        { name: 'Functional - Component with hooks', value: 'functional' },
        { name: 'Page - The file name becomes the route', value: 'page' },
        { name: 'Form - Form component with validation', value: 'form' },
        { name: 'Full - Component with a test', value: 'full' },
      ])) as string | undefined
    } else if (selectedType === 'service') {
      template = (await promptSystem.select('Choose service template:', [
        { name: 'CRUD - Full service with repository', value: 'crud' },
        { name: 'Repository - Service with repository pattern', value: 'repository' },
        { name: 'Minimal - Basic structure only', value: 'minimal' },
      ])) as string | undefined
    } else if (selectedType === 'route') {
      template = (await promptSystem.select('Choose route template:', [
        { name: 'CRUD - Full REST API routes', value: 'crud' },
        { name: 'Minimal - Basic routes only', value: 'minimal' },
      ])) as string | undefined
    }

    // Confirm overwrite if files exist
    const force = await promptSystem.confirm('Overwrite existing files if they exist?', false)

    // Show dry run first
    buildLogger.info('\n📋 Preview of files to be generated:\n')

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

      const proceed = await promptSystem.confirm('\nProceed with generation?', true)

      if (!proceed) {
        buildLogger.warn('Generation cancelled')
        return
      }

      // Generate for real
      generatorOptions.dryRun = false
      await generator.generate(generatorContext, generatorOptions)

      buildLogger.success(`Successfully generated ${selectedType}: ${name}`)
    } catch (error) {
      buildLogger.error(`Failed to generate ${selectedType}: ${error instanceof Error ? error.message : String(error)}`)
      throw error
    }
  },
}
