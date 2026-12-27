import { readdirSync, readFileSync } from 'fs'
import { join } from 'path'
import { describe, expect, it } from 'vitest'

// O build de produção importa estas pastas ao ligar: um import comum do Vite obrigaria a instalá-lo
// no servidor (com rolldown, lightningcss...), só para o desenvolvimento usar.
const PASTAS = ['core/framework', 'core/plugins', 'core/server', 'core/utils', 'app/server']

const files = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true, recursive: true })
    .filter((entry) => entry.isFile() && /\.tsx?$/.test(entry.name))
    .map((entry) => join(entry.parentPath, entry.name))

describe('servidor de produção', () => {
  it('só importa o Vite sob demanda ou como tipo', () => {
    const offenders = PASTAS.flatMap(files).filter((file) =>
      [...readFileSync(file, 'utf-8').matchAll(/^import\s+(?!type\b)([^;'"]*?)from\s+['"]vite['"]/gm)].some(
        ([, names = '']) => !/^\{\s*(type\s+\w+\s*,?\s*)+\}\s*$/.test(names),
      ),
    )
    expect(offenders).toEqual([])
  })
})
