import type { CliCommand, CliContext, PluginConfigSchema } from '../plugins/types'
import { fluxStackConfig } from '../config/system/index'
import { logger } from '../utils/logger/index'
import { buildLogger } from '../utils/build-logger'
import { wordDistance } from '../utils/word-distance'
import { createTimer, formatBytes, isProduction, isDevelopment } from '../utils/helpers'
import { createHash } from 'crypto'
import { createPluginUtils } from '@fluxstack/plugin-kit'

/** `passOptions`: o próprio comando lê as opções da linha de comando; as que não conhecemos não são erro. */
export type CLICommand = CliCommand & { passOptions?: boolean }

/** Nomes que saíram, com o que usar no lugar: a lista de todos os comandos esconderia a resposta. */
const REMOVED_NAMES = new Map([['make:component', 'saiu na 1.27.0: use make:live']])

const TRUE_WORDS = new Set(['true', '1', 'yes', 'on'])
const FALSE_WORDS = new Set(['false', '0', 'no', 'off'])

function parseBoolean(text: string): boolean | undefined {
  const word = text.toLowerCase()
  return TRUE_WORDS.has(word) ? true : FALSE_WORDS.has(word) ? false : undefined
}

function unknownOption(command: CLICommand, flag: string): string {
  const close = (command.options ?? [])
    .map(({ name }) => ({ name, changes: wordDistance(flag.replace(/^-+/, ''), name) }))
    .sort((a, b) => a.changes - b.changes)[0]
  const hint = close && close.changes <= 2 ? `Você quis dizer --${close.name}?` : `Veja 'flux help ${command.name}'`
  return `Opção desconhecida: ${flag}. ${hint}`
}

export class CliCommandRegistry {
  private commands = new Map<string, CLICommand>()
  private aliases = new Map<string, string>()
  private context: CliContext

  constructor() {
    const config = fluxStackConfig

    this.context = {
      config,
      logger,
      utils: {
        createTimer,
        formatBytes,
        isProduction,
        isDevelopment,
        getEnvironment: () => process.env.NODE_ENV || 'development',
        createHash: (data: string) => {
          return createHash('sha256').update(data).digest('hex')
        },
        deepMerge: (target: Record<string, unknown>, source: Record<string, unknown>) => {
          const result = { ...target }
          for (const key in source) {
            if (source[key] && typeof source[key] === 'object' && !Array.isArray(source[key])) {
              result[key] = this.context.utils.deepMerge(
                (result[key] as Record<string, unknown>) || {},
                source[key] as Record<string, unknown>,
              )
            } else {
              result[key] = source[key]
            }
          }
          return result
        },
        validateSchema: (data: Record<string, unknown>, schema: PluginConfigSchema) => {
          return createPluginUtils(logger).validateSchema(data, schema)
        },
      },
      workingDir: process.cwd(),
      packageInfo: {
        name: 'fluxstack',
        version: '1.0.0',
      },
    }
  }

  register(command: CLICommand): void {
    // Register main command
    this.commands.set(command.name, command)

    // Register aliases
    if (command.aliases) {
      for (const alias of command.aliases) {
        this.aliases.set(alias, command.name)
      }
    }
  }

  get(name: string): CLICommand | undefined {
    // Check direct command
    const command = this.commands.get(name)
    if (command) return command

    // Check alias
    const aliasTarget = this.aliases.get(name)
    if (aliasTarget) {
      return this.commands.get(aliasTarget)
    }

    return undefined
  }

  /** O que dizer de um comando que já existiu. */
  removedMessage(name: string): string | undefined {
    const instead = REMOVED_NAMES.get(name)
    return instead && `${name} ${instead}`
  }

  has(name: string): boolean {
    return this.commands.has(name) || this.aliases.has(name)
  }

  getAll(): CLICommand[] {
    return Array.from(this.commands.values())
  }

  getAllByCategory(): Map<string, CLICommand[]> {
    const categories = new Map<string, CLICommand[]>()

    for (const command of this.commands.values()) {
      if (command.hidden) continue

      const category = command.category || 'General'
      if (!categories.has(category)) {
        categories.set(category, [])
      }
      categories.get(category)!.push(command)
    }

    return categories
  }

  async execute(commandName: string, args: string[]): Promise<number> {
    const command = this.get(commandName)

    if (!command) {
      const removed = this.removedMessage(commandName)
      if (removed) {
        buildLogger.error(`❌ ${removed}`)
        return 1
      }
      buildLogger.error(`❌ Comando desconhecido: ${commandName}`)
      this.showHelp()
      return 1
    }

    // Um comando que lê as próprias opções e não declara nenhuma tem a sua ajuda.
    const ownHelp = command.passOptions && !command.options
    if (!ownHelp && args.some((arg) => arg === '--help' || arg === '-h')) {
      this.showCommandHelp(command)
      return 0
    }

    try {
      // Parse arguments and options
      const { parsedArgs, parsedOptions } = this.parseArgs(command, args)

      // Validate required arguments
      if (command.arguments) {
        for (const [i, arg] of command.arguments.entries()) {
          if (arg.required && !parsedArgs[i]) {
            buildLogger.error(`❌ Falta o argumento obrigatório: ${arg.name}`)
            this.showCommandHelp(command)
            return 1
          }
        }
      }

      // Validate required options
      if (command.options) {
        for (const option of command.options) {
          if (option.required && !(option.name in parsedOptions)) {
            buildLogger.error(`❌ Falta a opção obrigatória: --${option.name}`)
            this.showCommandHelp(command)
            return 1
          }
        }
      }

      // Execute command
      await command.handler(parsedArgs, parsedOptions, this.context)
      return 0
    } catch (error) {
      buildLogger.error('❌ O comando falhou:', error instanceof Error ? error.message : String(error))
      return 1
    }
  }

  private parseArgs(
    command: CLICommand,
    args: string[],
  ): { parsedArgs: unknown[]; parsedOptions: Record<string, unknown> } {
    const parsedArgs: unknown[] = []
    const parsedOptions: Record<string, unknown> = {}
    const rest = [...args]

    for (let arg = rest.shift(); arg !== undefined; arg = rest.shift()) {
      if (!/^--?[a-z]/i.test(arg)) {
        parsedArgs.push(this.convertType(arg, command.arguments?.[parsedArgs.length]?.type))
        continue
      }

      // --nome valor, --nome=valor, -n valor ou -n=valor
      const [flag = '', ...afterEquals] = arg.split('=')
      const inline = afterEquals.length > 0 ? afterEquals.join('=') : undefined
      const option = command.options?.find((o) => flag === `--${o.name}` || (o.short && flag === `-${o.short}`))
      if (!option) {
        if (command.passOptions) continue
        throw new Error(unknownOption(command, flag))
      }

      if (option.type === 'boolean') {
        const value = parseBoolean(inline ?? 'true')
        if (value === undefined)
          throw new Error(`--${option.name} é ligado ou desligado: use --${option.name} ou --${option.name}=false`)
        parsedOptions[option.name] = value
        continue
      }
      const followed = rest[0] !== undefined && !/^-(?!\d)/.test(rest[0])
      const text = inline ?? (followed ? rest.shift() : undefined)
      if (text === undefined) throw new Error(`--${option.name} precisa de um valor`)
      if (option.type === 'array') {
        parsedOptions[option.name] = [...((parsedOptions[option.name] as unknown[] | undefined) ?? []), text]
      } else {
        const value = this.convertType(text, option.type)
        if (Number.isNaN(value) || (option.type === 'number' && text.trim() === '')) {
          throw new Error(`--${option.name} precisa de um número, e não '${text}'`)
        }
        if (option.choices && !option.choices.includes(text)) {
          throw new Error(`--${option.name} aceita: ${option.choices.join(', ')}`)
        }
        parsedOptions[option.name] = value
      }
    }

    // Apply defaults
    if (command.arguments) {
      for (const [i, argDef] of command.arguments.entries()) {
        if (parsedArgs[i] === undefined && argDef.default !== undefined) {
          parsedArgs[i] = argDef.default
        }
      }
    }

    if (command.options) {
      for (const option of command.options) {
        if (!(option.name in parsedOptions) && option.default !== undefined) {
          parsedOptions[option.name] = option.default
        }
      }
    }

    return { parsedArgs, parsedOptions }
  }

  private convertType(
    value: string,
    type?: 'string' | 'number' | 'boolean' | 'array',
  ): string | number | boolean | string[] {
    if (!type || type === 'string') return value
    if (type === 'number') return Number(value)
    if (type === 'boolean') return value.toLowerCase() === 'true'
    if (type === 'array') return [value] // Convert single value to array
    return value
  }

  showHelp(): void {
    buildLogger.info(`
⚡ FluxStack: linha de comando

Uso:
  flux <comando> [opções] [argumentos]
  fluxstack <comando> [opções] [argumentos]

Comandos:`)

    const categories = this.getAllByCategory()

    for (const [category, commands] of categories) {
      buildLogger.info(`\n${category}:`)
      for (const command of commands) {
        const aliases = command.aliases?.length ? ` (${command.aliases.join(', ')})` : ''
        buildLogger.info(`  ${command.name}${aliases.padEnd(20)} ${command.description}`)
      }
    }

    buildLogger.info(`
Exemplos:
  flux dev                    # Liga o servidor de desenvolvimento
  flux build                  # Monta o build de produção
  flux create meu-app         # Cria um projeto
  flux help <comando>         # Mostra a ajuda de um comando

Use "flux help <comando>" para saber mais sobre um comando.`)
  }

  showCommandHelp(command: CLICommand): void {
    buildLogger.info(`\n${command.description}`)

    if (command.usage) {
      buildLogger.info(`\nUso:\n  ${command.usage}`)
    } else {
      let usage = `flux ${command.name}`

      if (command.arguments) {
        for (const arg of command.arguments) {
          if (arg.required) {
            usage += ` <${arg.name}>`
          } else {
            usage += ` [${arg.name}]`
          }
        }
      }

      if (command.options?.length) {
        usage += ` [opções]`
      }

      buildLogger.info(`\nUso:\n  ${usage}`)
    }

    if (command.arguments?.length) {
      buildLogger.info(`\nArgumentos:`)
      for (const arg of command.arguments) {
        const required = arg.required ? ' (obrigatório)' : ''
        const defaultValue = arg.default !== undefined ? ` (padrão: ${arg.default})` : ''
        buildLogger.info(`  ${arg.name.padEnd(15)} ${arg.description}${required}${defaultValue}`)
      }
    }

    if (command.options?.length) {
      buildLogger.info(`\nOpções:`)
      for (const option of command.options) {
        const short = option.short ? `-${option.short}, ` : '    '
        const required = option.required ? ' (obrigatório)' : ''
        const defaultValue = option.default !== undefined ? ` (padrão: ${option.default})` : ''
        buildLogger.info(`  ${short}--${option.name.padEnd(15)} ${option.description}${required}${defaultValue}`)
      }
    }

    if (command.examples?.length) {
      buildLogger.info(`\nExemplos:`)
      for (const example of command.examples) {
        buildLogger.info(`  ${example}`)
      }
    }

    if (command.aliases?.length) {
      buildLogger.info(`\nOutros nomes: ${command.aliases.join(', ')}`)
    }
  }
}

// Global registry instance
export const cliRegistry = new CliCommandRegistry()
