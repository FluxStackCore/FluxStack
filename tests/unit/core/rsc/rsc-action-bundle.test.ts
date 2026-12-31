// O código das Server Actions e o que elas importam do servidor não podem ir para o
// navegador: faz um build de verdade e procura.
import { execFileSync } from 'child_process'
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join, resolve } from 'path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

const ROOT = resolve(__dirname, '../../../..')
const out = mkdtempSync(join(tmpdir(), 'flux-acoes-'))

/** Todo o texto gerado para um ambiente, inclusive source maps. */
const bundle = (name: string) =>
  readdirSync(join(out, name), { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => readFileSync(join(entry.parentPath, entry.name), 'utf8'))
    .join('\n')

beforeAll(() => {
  execFileSync('bun', ['tests/fixtures/build-pages.ts', out], {
    cwd: ROOT,
    stdio: 'pipe',
    env: { ...process.env, NODE_ENV: 'production', RSC_ENABLED: 'true', FLUXSTACK_PAGES_DIR: 'tests/fixtures/pages' },
  })
}, 120_000)
afterAll(() => rmSync(out, { recursive: true, force: true }))

describe('build com Server Actions', () => {
  // Textos que só existem no servidor: dado, valor capturado, validação e login.
  const PRIVATE = ['SOMENTE-NO-SERVIDOR', 'VALOR-CAPTURADO', 'Pelo menos 2 letras', 'O login não foi iniciado']

  it('os textos estão no pacote do servidor (senão o teste abaixo não prova nada)', () => {
    const server = bundle('rsc')
    for (const text of PRIVATE) expect(server).toContain(text)
  })

  it.each(['client', 'ssr'])('e em nenhum arquivo de %s', (name) => {
    const code = bundle(name)
    for (const text of PRIVATE) expect(code).not.toContain(text)
  })

  it('a aba sabe o nome do próprio arquivo de entrada, que é o que o servidor informa', () => {
    const manifest = readFileSync(join(out, 'rsc', '__vite_rsc_assets_manifest.js'), 'utf8')
    const entry = /assets\/(index-[\w-]+\.js)/.exec(manifest)?.[1] ?? ''
    // De framework/version.ts, que compara os dois.
    expect(readFileSync(join(out, 'client', 'assets', entry), 'utf8')).toContain('fluxstack:reloaded')
  })

  it('cada client component tem o próprio arquivo', () => {
    const files = readdirSync(join(out, 'client', 'assets'))
    expect(files.some((file) => file.startsWith('_forms-'))).toBe(true)
  })

  it('a chave que cifra fica só no servidor e aceita RSC_ACTIONS_KEY', () => {
    const key = readFileSync(join(out, 'rsc', '__vite_rsc_encryption_key.js'), 'utf8')
    expect(key).toContain('process.env.RSC_ACTIONS_KEY')
    const generated = /"([A-Za-z0-9+/=]{44})"/.exec(key)?.[1]
    expect(generated).toBeDefined()
    expect(bundle('client')).not.toContain(generated)
  })
})
