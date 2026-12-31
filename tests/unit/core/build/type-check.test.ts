// @vitest-environment node
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { startTypeCheck } from '@core/build/type-check'

let project: string
beforeEach(() => {
  project = mkdtempSync(join(tmpdir(), 'tipos-'))
  mkdirSync(join(project, 'node_modules'))
  writeFileSync(join(project, 'tsconfig.json'), '{ "compilerOptions": { "types": [], "strict": true } }')
})
afterEach(() => rmSync(project, { recursive: true, force: true }))

const installTypeScript = () =>
  symlinkSync(resolve('node_modules/typescript'), join(project, 'node_modules', 'typescript'), 'junction')

it('sem erro devolve null; com erro, o arquivo e a linha', async () => {
  installTypeScript()
  writeFileSync(join(project, 'a.ts'), 'export const titulo = "x"\n')
  expect((await startTypeCheck(project))?.errors).toBeNull()

  writeFileSync(join(project, 'a.ts'), 'export const titulo: number = "x"\n')
  expect((await startTypeCheck(project))?.errors).toMatch(/a\.ts\(1,14\): error TS2322/)
}, 60_000)

it('sem o TypeScript instalado (imagem de produção) não confere', () => {
  expect(startTypeCheck(project)).toBeNull()
})

it('o tsc não lê app/client/dist, que o build refaz ao mesmo tempo', () => {
  expect(readFileSync('tsconfig.json', 'utf8')).toContain('"app/client/dist/**/*"')
})
