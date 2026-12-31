// O guia "Vindo do Next.js" não pode envelhecer calado (FluxStackCore/FluxStack#150): cada exemplo do lado FluxStack tem
// uma cópia em tests/fixtures/vindo-do-next/, que o `bunx tsc --noEmit` confere. Este teste garante que a cópia é o que
// o guia mostra. Mudou o guia? Copie o bloco para o arquivo, trocando só os imports listados em `inFixture`.
import { describe, expect, it } from 'vitest'
import { existsSync, readdirSync, readFileSync } from 'fs'
import { join } from 'path'

const ROOT = join(import.meta.dirname, '../../..')
const FIXTURES = 'tests/fixtures/vindo-do-next'

/** `app/client/src/pages/conta.tsx` → `pages/conta.tsx`; `app/server/live/X.ts` → `server/live/X.ts`. */
const fixturePath = (projectPath: string) => projectPath.replace(/^app\/(client\/src\/)?/, '')

/** No projeto, os exemplos se acham por caminho relativo e por `@server`; aqui, a partir da pasta das cópias. */
const inFixture = (code: string) =>
  code
    .replace(/'(?:\.\.\/)+framework\//g, "'@client/src/framework/")
    .replace(/'@server\/(services\/produtos|live\/LiveEstoque)'/g, `'@/${FIXTURES}/server/$1'`)

const guide = readFileSync(join(ROOT, 'LLMD/guides/vindo-do-next.md'), 'utf-8').replaceAll('\r', '')
const examples = [...guide.matchAll(/```tsx?\n(\/\/ FluxStack: (app\/[^\n ]+)\n[\s\S]*?)```/g)].map(
  ([, code = '', path = '']) => ({ path, code }),
)

describe('exemplos do guia Vindo do Next.js', () => {
  it('o guia tem os exemplos', () => {
    expect(examples.length).toBeGreaterThanOrEqual(11)
  })

  it.each(examples)('$path é igual à cópia conferida pelos tipos', ({ path, code }) => {
    const copy = join(ROOT, FIXTURES, fixturePath(path))
    expect(existsSync(copy), `falta ${FIXTURES}/${fixturePath(path)}`).toBe(true)
    expect(readFileSync(copy, 'utf-8').replaceAll('\r', '')).toBe(inFixture(code))
  })

  it('não sobra cópia de um exemplo que saiu do guia', () => {
    const copies = readdirSync(join(ROOT, FIXTURES), { recursive: true, encoding: 'utf-8' })
      .filter((file) => /\.tsx?$/.test(file))
      .map((file) => file.replaceAll('\\', '/'))
    expect(copies.sort()).toEqual(examples.map(({ path }) => fixturePath(path)).sort())
  })
})
