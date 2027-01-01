/**
 * Arquivos do projeto, vistos do core. O core não os importa, nem por apelido (`@server/...`) nem por `../../app`:
 * dentro de node_modules nenhum dos dois chegaria ao projeto. Carrega ao rodar, a partir da pasta do projeto.
 */
import { realpathSync } from 'fs'
import { resolve } from 'path'
import { pathToFileURL } from 'url'

/**
 * A pasta do projeto, com os atalhos resolvidos. Aberto por uma junção do Windows, o `process.cwd()` devolve o caminho
 * da junção, e o Bun e o Vite dão a cada arquivo o caminho verdadeiro: comparados, nenhum arquivo seria do projeto.
 */
export const projectRoot = (dir = process.cwd()): string => realpathSync(dir)

/** `T` é o que o core usa do módulo: o mínimo, escrito por quem chama. */
export function importFromProject<T>(path: string, root = projectRoot()): Promise<T> {
  return import(pathToFileURL(resolve(root, path)).href) as Promise<T>
}
