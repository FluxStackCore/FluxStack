/** Transforma qualquer coisa lançada num `DevError`: mensagem limpa, lugar no arquivo original e o que fazer. */
import { readFileSync } from 'fs'
import { resolve } from 'path'
import { stripVTControlCharacters } from 'util'
import { hintFor, NEXT_ONLY } from './hints'
import { codeAround, isProjectFile, parseStack, relativePath } from './stack'
import type { DevError, Frame, Place } from './types'

export interface DescribeOptions {
  title: string
  root: string
  /** Leva uma linha da pilha ao arquivo original (caminho relativo à raiz). */
  toOriginal?: ((frame: Frame) => Frame) | undefined
  place?: Place | undefined
  hint?: string | undefined
  /** A pilha dos componentes que o React estava desenhando: às vezes o erro só passa pelo código dele. */
  componentStack?: string | undefined
}

/** O que os erros do Vite e do Bun trazem além da mensagem. */
interface CompileError {
  id?: string
  loc?: { file?: string; line?: number; column?: number }
  position?: { file?: string; line?: number; column?: number } | null
}

// biome-ignore lint/suspicious/noControlCharactersInRegex: tira o que mexeria com o terminal
const CONTROL = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g
const cleanText = (text: string) => stripVTControlCharacters(text).replace(CONTROL, '')

const readSource = (root: string, file: string): string => {
  try {
    return readFileSync(resolve(root, file), 'utf8')
  } catch {
    return ''
  }
}

function placeOf(source: string, index: number, file: string): Place {
  const before = source.slice(0, index).split('\n')
  return { file, line: before.length, column: (before.at(-1)?.length ?? 0) + 1 }
}

/** Onde `file` importa `specifier`. */
function importPlace(root: string, file: string, specifier: string): Place {
  const source = readSource(root, file)
  const index = [`'${specifier}'`, `"${specifier}"`].map((quoted) => source.indexOf(quoted)).find((at) => at >= 0)
  return placeOf(source, index ?? 0, file)
}

interface Known {
  message: string
  place?: Place | undefined
  hint?: string | undefined
}

/** `Failed to load url`, `Cannot find module`, `Failed to resolve import`: o mesmo erro, dito de três jeitos. */
function missingImport(message: string, root: string): Known | null {
  const [, url, urlImporter] = /^Failed to load url (\S+) .*? in (.+?)\. Does the file exist/.exec(message) ?? []
  const [, name, importer] =
    /^Cannot find (?:module|package) '(.+?)' (?:imported )?from '?(.+?)'?$/m.exec(message) ?? []
  const [, source, from] = /^Failed to resolve import "(.+?)" from "(.+?)"/.exec(message) ?? []
  const specifier = url ?? name ?? source
  const file = urlImporter ?? importer ?? (from && resolve(root, 'app/client', from))
  if (!specifier || !file) return null

  const path = relativePath(root, file)
  const place = importPlace(root, path, specifier)
  const isPackage = !/^(?:[./]|@(?:\/|app|server|client|core|config|shared)\b)/.test(specifier)
  const packageName = specifier
    .split('/')
    .slice(0, specifier.startsWith('@') ? 2 : 1)
    .join('/')
  return isPackage
    ? {
        message: `O pacote '${packageName}' não está instalado`,
        place,
        hint: packageName === 'next' ? NEXT_ONLY : `rode: bun add ${packageName}`,
      }
    : {
        message: `O arquivo '${specifier}' não existe`,
        place,
        hint: `confira o nome (maiúsculas contam) e a pasta: o caminho começa em ${path.replace(/\/[^/]*$/, '/')}.`,
      }
}

/** `Export named 'x' not found in module 'y'` (Bun). O arquivo que importa só aparece se for achado pelo nome. */
function missingExport(message: string, root: string): Known | null {
  const [, name, module] = /Export named '(.+?)' not found in module '(.+?)'/.exec(message) ?? []
  if (!name || !module) return null
  const file = relativePath(root, module)
  return {
    message: `${file} não exporta '${name}'`,
    place: { file, line: 1, column: 1 },
    hint: `confira o nome no \`export\` de ${file} e em quem o importa.`,
  }
}

/** Erro de sintaxe do Vite: `[PARSE_ERROR] mensagem ╭─[ arquivo:5:7 ]`. */
function syntaxError(message: string, root: string): Known | null {
  const found = /\[(?:PARSE_ERROR|\w+)\] (?:Error: )?(.+)\n\s*╭─\[ (.+?):(\d+):(\d+) \]/.exec(message)
  if (!found) return null
  const [, text = '', file = '', line, column] = found
  const [, opened] = /│\s+(?:─*┬─*)/.test(message) ? (/JSX closing tag for '(.+?)'/.exec(text) ?? []) : []
  return {
    message: text,
    place: { file: relativePath(root, resolve(root, file)), line: Number(line), column: Number(column) },
    hint: opened ? `feche a tag: </${opened}>` : 'há um erro de escrita nesta linha ou logo antes dela.',
  }
}

/** O que `config/` recusou: uma linha por campo, e as variáveis que faltam no `.env`. */
interface ConfigProblems {
  lines: string[]
  missing: string[]
}

/**
 * O `@fluxstack/config` seguinte ao 1.1.0 marca o erro com `code` e cada problema da lista `errors` com o seu, mais
 * a variável em `env`: o texto é só mostrado, e o que decidir vem dos códigos.
 */
function configByCode(error: Error): ConfigProblems | null {
  if (!('code' in error) || error.code !== 'CONFIG_INVALID') return null
  const problems: unknown[] = 'errors' in error && Array.isArray(error.errors) ? error.errors : []
  const lines: string[] = []
  const missing: string[] = []
  for (const item of problems) {
    if (typeof item !== 'object' || item === null || !('message' in item) || typeof item.message !== 'string') continue
    const value = 'value' in item ? item.value : undefined
    lines.push(cleanText(item.message + (value === undefined ? '' : `; valor recebido: ${JSON.stringify(value)}`)))
    if ('code' in item && item.code === 'REQUIRED' && 'env' in item && typeof item.env === 'string') {
      missing.push(cleanText(item.env))
    }
  }
  return lines.length > 0 ? { lines, missing } : null
}

/** O 1.1.0, que projetos já criados podem ter, não tem código: `- Field 'chave' is required: set PAGAMENTO_KEY`. */
function configByText(message: string): ConfigProblems | null {
  if (!message.startsWith('Configuration validation failed')) return null
  const problems = [...message.matchAll(/^\s+- (.+)$/gm)].map(([, text = '']) => text)
  return {
    lines: problems.map((text) =>
      text.replace(/^Field '(.+?)' is required: set (\w+)$/, "Falta a variável de ambiente $2 (campo '$1')"),
    ),
    missing: problems.flatMap((text) => /is required: set (\w+)/.exec(text)?.[1] ?? []),
  }
}

function badConfig(error: Error, message: string): Known | null {
  const found = configByCode(error) ?? configByText(message)
  if (!found) return null
  // Dois campos podem ler a mesma variável: no .env ela é uma linha só.
  const missing = [...new Set(found.missing)]
  return {
    message: found.lines.join('\n'),
    hint:
      missing.length > 0
        ? `ponha no arquivo .env e ligue de novo:\n${missing.map((name) => `${name}=...`).join('\n')}`
        : 'corrija o valor no arquivo .env e ligue de novo.',
  }
}

/**
 * As mensagens do próprio framework dizem o lugar (`em arquivo:linha:coluna`, sozinho numa linha) e terminam em
 * `O que fazer: ...`. No texto, e não em campos do erro, porque o Vite repassa só o texto.
 */
function ownMessage(raw: string, root: string): Known {
  const [text = '', hint] = raw.split(/\n\s*O que fazer: /)
  const [line, file, row, column] = /\n\s*em (\S+):(\d+):(\d+)(?=\n|$)/.exec(text) ?? []
  const [, importer, imported] = /^Código do servidor no navegador: (\S+) importa (\S+)\.$/m.exec(text) ?? []
  const message = (line ? text.replace(line, '') : text).trimEnd()
  if (file) return { message, hint, place: { file, line: Number(row), column: Number(column) } }
  if (!importer || !imported) return { message, hint }
  const lines = readSource(root, importer).split('\n')
  const name = imported.replace(/^.*\/|\.\w+$/g, '')
  const index = lines.findIndex((code) => /^\s*(?:import|export)\b/.test(code) && code.includes(name))
  return { message, hint, place: { file: importer, line: Math.max(0, index) + 1, column: 1 } }
}

function compilePlace(error: CompileError, root: string): Place | undefined {
  const { line, column = 0, file = error.id } = error.position ?? error.loc ?? {}
  if (!file || !line) return undefined
  const path = relativePath(root, file)
  return /(?:^|\/)node_modules\//.test(path)
    ? undefined
    : { file: path, line, column: error.position ? column : column + 1 }
}

const nameAndMessage = (error: Error) =>
  cleanText(error.name === 'Error' || !error.name ? error.message : `${error.name}: ${error.message}`)

export function describeDevError(error: unknown, options: DescribeOptions): DevError {
  const { title, root, toOriginal = (frame) => ({ ...frame, file: relativePath(root, frame.file) }) } = options
  const thrown = error instanceof Error ? error : new Error(typeof error === 'string' ? error : JSON.stringify(error))
  const raw = cleanText(thrown.message)
  const known =
    missingImport(raw, root) ??
    missingExport(raw, root) ??
    syntaxError(raw, root) ??
    badConfig(thrown, raw) ??
    ownMessage(raw, root)

  const frames = parseStack(thrown.stack ?? '').map(toOriginal)
  const own = frames.filter(({ file }) => isProjectFile(file))
  const drawing = parseStack(options.componentStack ?? '').map(toOriginal)
  const stack = own.length > 0 ? own : drawing.filter(({ file }) => isProjectFile(file))
  const place = options.place ?? known.place ?? compilePlace(thrown as CompileError, root) ?? stack[0]
  // Erro de compilação: a pilha é a do compilador, e não ajuda.
  const compiled = place !== undefined && place !== stack[0] && options.place === undefined

  const causes: string[] = []
  for (let cause = thrown.cause; cause !== undefined && causes.length < 5; ) {
    causes.push(cause instanceof Error ? nameAndMessage(cause) : cleanText(String(cause)))
    cause = cause instanceof Error ? cause.cause : undefined
  }

  const message = known.message || thrown.name
  const context = { file: place?.file, source: place && readSource(root, place.file) }
  const inNext = frames.some(({ file }) => file.includes('node_modules/next/'))
  return {
    id: [message, place?.file, place?.line].join('|'),
    title,
    message,
    hint:
      options.hint ??
      known.hint ??
      (inNext ? NEXT_ONLY : undefined) ??
      hintFor(message, context) ??
      causes.map((c) => hintFor(c, context)).find(Boolean),
    place,
    code: place && codeAround(root, place),
    stack: compiled ? [] : stack,
    hidden: compiled ? [] : frames.filter(({ file }) => !isProjectFile(file)),
    causes,
  }
}
