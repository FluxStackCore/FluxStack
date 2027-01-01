// @vitest-environment node
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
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

it('as listas que sobraram, em core/ (antes da 1.27.0) e em app/server/live/ (do dev), saem antes da conferência: um componente apagado não é erro de tipo', () => {
  installTypeScript()
  writeFileSync(
    join(project, 'tsconfig.json'),
    '{ "compilerOptions": { "types": [], "module": "esnext", "paths": { "@app/*": ["./app/*"] } } }',
  )
  mkdirSync(join(project, 'app/server/live'), { recursive: true })
  mkdirSync(join(project, 'core/server/live'), { recursive: true })
  writeFileSync(join(project, 'core/server/live/auto-generated-components.ts'), "import '@app/server/live/Apagado'\n")
  writeFileSync(join(project, 'core/server/live/index.ts'), 'export {}\n')
  writeFileSync(join(project, 'app/server/live/auto-generated-components.ts'), "import './Apagado'\n")
  writeFileSync(join(project, 'package.json'), '{ "version": "1.0.0" }')
  // O build roda no Bun; o Vitest, no Node. Cliente e servidor não são gerados: só interessam os tipos.
  const script = `
    const { FluxStackBuilder } = await import('@core/build')
    const { fluxStackConfig } = await import('@config')
    process.chdir(${JSON.stringify(project)})
    const builder = new FluxStackBuilder(fluxStackConfig)
    builder.buildClient = builder.buildServer = async () => ({ success: false, duration: 0, error: 'fim' })
    await builder.build({ typeCheck: true })`
  const { stdout, stderr } = spawnSync('bun', ['-e', script], { encoding: 'utf-8' })
  expect(stdout + stderr).toMatch(/Tipos conferidos/)
  expect(readdirSync(join(project, 'core/server/live'))).toEqual(['index.ts'])
  expect(readdirSync(join(project, 'app/server/live'))).toEqual([])
}, 60_000)
