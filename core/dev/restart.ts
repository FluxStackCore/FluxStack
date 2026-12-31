/**
 * Religa o servidor do `bun run dev` por uma mudança num arquivo que o `bun --watch` não vê, como um `.sql`.
 *
 * Ele religa quando muda um arquivo que o servidor importou, menos os de node_modules, onde o framework pode estar.
 * Por isso o arquivo regravado é do projeto, em `.fluxstack/`, e não este.
 */
import { existsSync, mkdirSync, writeFileSync } from 'fs'
import { join } from 'path'
import { pathToFileURL } from 'url'

const FOLDER = '.fluxstack'

/** Importa o arquivo, para o `bun --watch` passar a vigiá-lo, e devolve como religar. */
export async function watchRestart(root = process.cwd()): Promise<() => void> {
  const file = join(root, FOLDER, 'restart.ts')
  const write = () => {
    mkdirSync(join(root, FOLDER), { recursive: true })
    // Fora do Git também num projeto antigo, cujo .gitignore não conhece a pasta.
    if (!existsSync(join(root, FOLDER, '.gitignore'))) writeFileSync(join(root, FOLDER, '.gitignore'), '*\n')
    writeFileSync(file, '// O dev regrava este arquivo quando precisa religar o servidor.\nexport {}\n')
  }
  // Só se falta: o aviso de uma gravação feita agora poderia chegar depois do import, e o servidor religaria sem parar.
  if (!existsSync(file)) write()
  await import(pathToFileURL(file).href)
  return write
}
