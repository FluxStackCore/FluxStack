import { existsSync, mkdirSync, writeFileSync } from 'fs'
import { join } from 'path'

/** O que o dev e o build geram fica aqui, na raiz do projeto: o framework não escreve na própria pasta. */
export const GENERATED_DIR = '.fluxstack'

/** A pasta, criada se faltar. Fica fora do Git também num projeto antigo, cujo .gitignore não a conhece. */
export function generatedDir(root = process.cwd()): string {
  const dir = join(root, GENERATED_DIR)
  const ignore = join(dir, '.gitignore')
  if (!existsSync(ignore)) {
    mkdirSync(dir, { recursive: true })
    writeFileSync(ignore, '*\n')
  }
  return dir
}
