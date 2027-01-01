import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { publicPackages, startSecurityCheck, type SecurityCheckOptions } from '@core/cli/security-notice'

const LOCK = `{
  "lockfileVersion": 1,
  "workspaces": {
    "": { "name": "empresa-secreta", "dependencies": { "react": "^19.0.0", }, },
    "packages/interno": { "name": "@empresa/interno", },
  },
  "packages": {
    "react": ["react@19.0.0", "", {}, "sha512-a=="],
    "velho/react": ["react@18.2.0", "", {}, "sha512-b=="],
    "@scalar/types": ["@scalar/types@0.1.7", "", { "dependencies": { "zod": "^3.23.8" } }, "sha512-h=="],
    "zod": ["zod@3.25.76", "", {}, "sha512-g=="],
    "apelido": ["is-odd@3.0.1", "", {}, "sha512-c=="],
    "@babel/core": ["@babel/core@7.0.0-beta.1", "", {}, "sha512-d=="],
    "@empresa/interno": ["@empresa/interno@workspace:packages/interno"],
    "@empresa/privado": ["@empresa/privado@1.0.0", "https://npm.empresa.com/privado-1.0.0.tgz", {}, "sha512-e=="],
    "pasta-secreta": ["pasta-secreta@file:../pasta", {}],
    "tar-secreto": ["tar-secreto@./x.tgz", {}, "sha512-f=="],
    "git-secreto": ["git-secreto@github:empresa/git-secreto#abc", {}, "empresa-git-secreto-abc"],
  }
}`

const ADVISORIES = {
  react: [
    { title: 'RCE', severity: 'critical', url: 'https://aviso/1', vulnerable_versions: '>=19.0.0 <19.3.1 || <1.0.0' },
  ],
  'is-odd': [{ title: 'leve', severity: 'low', url: 'https://aviso/2', vulnerable_versions: '<9.0.0' }],
}
/** O bastante para as faixas daqui; no comando vale o Bun.semver. */
const satisfies = (version: string, range: string) =>
  range
    .split('||')
    .some((part) =>
      part.includes('19.3.1') ? version.startsWith('19') : part.includes('9.0.0') && version === '3.0.1',
    )

describe('aviso de segurança', () => {
  let cwd: string
  let sent: string[]
  beforeEach(() => {
    cwd = mkdtempSync(join(tmpdir(), 'fluxstack-security-'))
    sent = []
    mkdirSync(join(cwd, 'node_modules'))
    writeFileSync(join(cwd, 'bun.lock'), LOCK)
    writeFileSync(join(cwd, 'package.json'), '{"name":"empresa-secreta","dependencies":{"react":"^19.0.0"}}')
  })
  afterEach(() => rmSync(cwd, { recursive: true, force: true }))

  const start = (extra: Partial<SecurityCheckOptions> = {}) =>
    startSecurityCheck({
      enabled: true,
      cwd,
      satisfies,
      request: async (body) => {
        sent.push(body)
        return ADVISORIES
      },
      ...extra,
    })

  it('o zod do Swagger, que só lê a configuração dele, não assusta quem acabou de criar o projeto', () => {
    expect(publicPackages(LOCK)).not.toHaveProperty('zod')
    const zod = (from: string, to: string) => publicPackages(LOCK.replace(from, to)).zod
    expect(zod('"react": "^19.0.0",', '"react": "^19.0.0", "zod": "^3.0.0",')).toEqual(['3.25.76'])
    expect(zod('["is-odd@3.0.1", "", {}', '["is-odd@3.0.1", "", { "peerDependencies": { "zod": "3" } }')).toEqual([
      '3.25.76',
    ])
  })

  it('só nome e versão do que veio do npm público saem da máquina', async () => {
    const expected = {
      react: ['19.0.0', '18.2.0'],
      '@scalar/types': ['0.1.7'],
      'is-odd': ['3.0.1'],
      '@babel/core': ['7.0.0-beta.1'],
    }
    expect(publicPackages(LOCK)).toEqual(expected)
    await start().ready
    expect(sent.map((body) => JSON.parse(body))).toEqual([expected])
    expect(sent[0]).not.toMatch(/secret|empresa/)
  })

  it('diz a falha, a versão que corrige e o comando; as leves de outros pacotes ficam para o bun audit', async () => {
    const text = await start().ready
    expect(text).toContain('react 19.0.0 (critical): RCE')
    expect(text).toContain('use a 19.3.1 ou mais nova · https://aviso/1')
    expect(text).toContain('bun update react\n')
    expect(text).not.toMatch(/18\.2\.0|is-odd/)
  })

  it('fluxstack é o framework: avisa de qualquer falha, e diz como passar da versão que o projeto pede (#116)', async () => {
    writeFileSync(
      join(cwd, 'bun.lock'),
      '{ "workspaces": { "": {} }, "packages": { "fluxstack": ["fluxstack@1.27.0", "", {}, "x"] } }',
    )
    writeFileSync(join(cwd, 'package.json'), '{"dependencies":{"fluxstack":"~1.27.0"}}')
    const advisory = { title: 'X', severity: 'low', url: 'https://aviso/9', vulnerable_versions: '<1.27.1' }
    const text = await start({ request: async () => ({ fluxstack: [advisory] }), satisfies: () => true }).ready
    expect(text).toContain('O que atende o seu site:\n  fluxstack 1.27.0 (low): X')
    expect(text).toContain('bun update fluxstack\n')
    expect(text).toContain('bun run cli upgrade')
  })

  it('pergunta uma vez por dia', async () => {
    expect(await start().ready).not.toBe('')
    expect(await start().ready).toBe('')
    expect(sent).toHaveLength(1)
  })

  it('sem internet fica calado e tenta de novo na próxima', async () => {
    expect(await start({ request: () => Promise.reject(new Error('offline')) }).ready).toBe('')
    expect(await start().ready).not.toBe('')
  })

  it('o build não espera: termina com a resposta que houver', async () => {
    const check = start({
      request: (_body, signal) => new Promise((_, reject) => signal.addEventListener('abort', reject)),
    })
    expect(check.finish()).toBe('')
    expect(await check.ready).toBe('')
  })

  it('desligado, ou sem bun.lock que dê para ler, não pergunta nada', async () => {
    expect(await start({ enabled: false }).ready).toBe('')
    writeFileSync(join(cwd, 'bun.lock'), 'não é um lock')
    expect(await start().ready).toBe('')
    expect(sent).toEqual([])
    expect(existsSync(join(cwd, 'node_modules/.cache'))).toBe(false)
  })
})
