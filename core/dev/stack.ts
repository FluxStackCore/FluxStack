/** Lê a pilha de um erro e leva cada linha ao arquivo que a pessoa escreveu. */
import { readFileSync } from 'fs'
import { SourceMap } from 'module'
import { relative, resolve } from 'path'
import { frameworkPath } from '../utils/framework-path'
import type { CodeLine, Frame, Place } from './types'

/** `at fn (arquivo:1:2)`, `at async fn (...)`, `at arquivo:1:2` (Chrome, Bun) e `fn@arquivo:1:2` (Firefox, Safari). */
const CHROME = /^\s*at (?:async )?(?:(.*?) \()?((?:\w+:\/\/|[A-Za-z]:[\\/]|\/).*?):(\d+):(\d+)\)?$/
const FIREFOX = /^(?:async\*)?([^@]*)@(.+?):(\d+):(\d+)$/

export function parseStack(stack: string): Frame[] {
  return stack.split('\n').flatMap((text) => {
    const [, fn = '', file, line, column] = CHROME.exec(text) ?? FIREFOX.exec(text.trim()) ?? []
    return file ? [{ fn, file, line: Number(line), column: Number(column) }] : []
  })
}

/** `file:///C:/app/x.ts?v=1` → `C:/app/x.ts` */
export const cleanPath = (file: string) =>
  file
    .replace(/^file:\/\/\/?(?=[A-Za-z]:)/, '')
    .replace(/^file:\/\//, '')
    .replace(/[?#].*$/, '')
    .replace(/\\/g, '/')

/** Caminho a partir da raiz do projeto, como o terminal e o editor abrem. */
export const relativePath = (root: string, file: string) => relative(root, cleanPath(file)).replace(/\\/g, '/')

/**
 * O código da pessoa: nem biblioteca, nem o framework que veio no projeto. Os campos da configuração do framework
 * contam: é neles que um valor errado do `.env` aparece. Módulo que o Vite inventa começa com `\0` e não é arquivo.
 */
export function isProjectFile(file: string): boolean {
  const own = frameworkPath(file)
  if (own !== undefined) return own.startsWith('config/system/')
  return !/^(?:\.\.|\/|\0|[A-Za-z]:)|(?:^|\/)node_modules\/|^app\/client\/\.live-stubs\//.test(file)
}

/**
 * O Vite roda o código do servidor dentro de uma função: a pilha conta também as linhas do cabeçalho dela e a do
 * `"use strict"`.
 */
export const VITE_WRAPPER_LINES = (() => {
  const AsyncFunction = (async () => {}).constructor as FunctionConstructor
  const [header = ''] = String(new AsyncFunction('a', '/*code*/')).split('/*code*/')
  return header.split('\n').length
})()

/** A posição no arquivo original, a partir da do código compilado; null se o mapa não a conhece. */
export function mapPlace(
  map: Omit<ConstructorParameters<typeof SourceMap>[0], 'sourceRoot'>,
  line: number,
  column: number,
): Pick<Place, 'line' | 'column'> | null {
  const found = new SourceMap({ sourceRoot: '', ...map }).findEntry(line - 1, column - 1)
  return 'originalLine' in found ? { line: found.originalLine + 1, column: found.originalColumn + 1 } : null
}

const AROUND = 3

/** As linhas em volta da que falhou. Só de código: um `.env` nunca aparece. */
export function codeAround(root: string, { file, line }: Place): CodeLine[] | undefined {
  if (!/\.(?:[cm]?[jt]sx?|css|json)$/.test(file)) return undefined
  try {
    const lines = readFileSync(resolve(root, file), 'utf8').split(/\r?\n/)
    if (line < 1 || line > lines.length) return undefined
    const first = Math.max(1, line - AROUND)
    return lines.slice(first - 1, line + AROUND).map((text, i) => ({ line: first + i, text }))
  } catch {
    return undefined
  }
}
