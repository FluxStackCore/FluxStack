import { readFileSync, writeFileSync } from 'fs'

/** O que procurar e o que pôr no lugar. */
export type Edit = [RegExp, string]

/**
 * Muda um arquivo copiado do modelo. Um trecho que não existe mais é erro: o projeto sairia com a linha errada, e sem
 * ninguém saber.
 */
export function editFile(path: string, edits: Edit[], what: string): void {
  let text = readFileSync(path, 'utf-8').replaceAll('\r\n', '\n')
  for (const [found, replacement] of edits) {
    const before = text
    text = text.replace(found, replacement)
    if (text === before) throw new Error(`${what}: ${path} mudou, e não achei ${found}`)
  }
  writeFileSync(path, text)
}
