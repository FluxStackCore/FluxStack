// O valor errado numa configuração do projeto para o build antes de montar qualquer coisa. O framework não importa a
// pasta config/ do projeto: sem esta conferência, no SPA o build passava e só o servidor publicado não ligava.
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { stripVTControlCharacters } from 'node:util'
import { afterEach, expect, it } from 'vitest'

const projects: string[] = []
afterEach(() => {
  for (const dir of projects.splice(0)) rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
})

/** Um projeto só com a configuração: montar de verdade falharia por outro motivo, com outra mensagem. */
function build(config: string, rsc: boolean, flags: string[] = []) {
  const dir = mkdtempSync(join(tmpdir(), 'fluxstack-config-'))
  projects.push(dir)
  mkdirSync(join(dir, 'config'))
  writeFileSync(join(dir, 'config', 'index.ts'), "export { lojaConfig } from './loja.config'\n")
  writeFileSync(
    join(dir, 'config', 'loja.config.ts'),
    `import { config, defineConfig } from ${JSON.stringify(resolve('core/config/define.ts'))}\n${config}\n`,
  )
  const { status, stdout, stderr } = spawnSync('bun', [resolve('core/cli/index.ts'), 'build', ...flags], {
    cwd: dir,
    encoding: 'utf-8',
    env: { ...process.env, NODE_ENV: 'production', RSC_ENABLED: String(rsc), LOJA_FRETE: 'muito' },
  })
  return { dir, status, output: stripVTControlCharacters(stdout + stderr) }
}

const WRONG = "export const lojaConfig = defineConfig({ frete: config.number('LOJA_FRETE', 20) })"

it.each([
  ['no SPA', false, []],
  ['com páginas no servidor', true, []],
  ['só o backend', false, ['--backend-only']],
  ['só o frontend', false, ['--frontend-only']],
])(
  'valor errado no .env para o build, com a variável e o arquivo: %s',
  (_caso, rsc, flags) => {
    const { dir, status, output } = build(WRONG, rsc, flags)
    expect(status).toBe(1)
    expect(output).toContain('O build não começou')
    expect(output).toContain('LOJA_FRETE')
    expect(output).toContain('config/loja.config.ts:2')
    expect(output).toContain('.env e rode o build de novo')
    expect(output).not.toContain('prerender')
    expect(existsSync(join(dir, 'dist'))).toBe(false)
  },
  60_000,
)

it('com a configuração certa, o build segue', () => {
  const { output } = build("export const lojaConfig = defineConfig({ nome: config.string('LOJA_NOME', 'x') })", false)
  expect(output).not.toContain('O build não começou')
  expect(output).toContain('FluxStack Build')
}, 60_000)
