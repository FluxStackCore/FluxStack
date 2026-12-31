/**
 * Arquivos do projeto, vistos do core. O core não os importa, nem por apelido (`@server/...`) nem por `../../app`:
 * dentro de node_modules nenhum dos dois chegaria ao projeto. Carrega ao rodar, a partir da pasta do projeto.
 */
import { resolve } from 'path'
import { pathToFileURL } from 'url'

/** `T` é o que o core usa do módulo: o mínimo, escrito por quem chama. */
export function importFromProject<T>(path: string, root = process.cwd()): Promise<T> {
  return import(pathToFileURL(resolve(root, path)).href) as Promise<T>
}
