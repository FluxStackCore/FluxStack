/**
 * Religa o servidor do `bun run dev` por uma mudança num arquivo que o `bun --watch` não vê, como um `.sql`.
 *
 * Ele religa quando muda um arquivo que o servidor importou, menos os de node_modules, onde o framework pode estar.
 * Por isso o arquivo regravado é do projeto, em `.fluxstack/`, e não este.
 */
import { existsSync, writeFileSync } from 'fs'
import { join } from 'path'
import { pathToFileURL } from 'url'
import { generatedDir } from '../utils/generated-dir'

/** Importa o arquivo, para o `bun --watch` passar a vigiá-lo, e devolve como religar. */
export async function watchRestart(root = process.cwd()): Promise<() => void> {
  const file = join(generatedDir(root), 'restart.ts')
  const write = () =>
    writeFileSync(
      join(generatedDir(root), 'restart.ts'),
      '// O dev regrava este arquivo quando precisa religar o servidor.\nexport {}\n',
    )
  // Só se falta: o aviso de uma gravação feita agora poderia chegar depois do import, e o servidor religaria sem parar.
  if (!existsSync(file)) write()
  await import(/* @vite-ignore */ pathToFileURL(file).href)
  return write
}
