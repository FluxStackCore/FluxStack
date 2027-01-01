// Página que não pôde ser gerada derruba o build: sem isto, um deploy sairia sem ela e sem aviso.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fluxStackConfig } from '@config'
import { FluxStackBuilder } from '@core/build'
import { checkPages, failureHint, prerenderPages, type RscBundle } from '@core/build/prerender'

// O verdadeiro importa de 'bun', e o Vitest roda no Node.
vi.mock('@core/build/bundler', () => ({
  Bundler: class {
    bundleClient = async () => ({ success: true, duration: 1 })
  },
}))

const start = process.cwd()
let project: string

beforeEach(() => {
  project = mkdtempSync(join(tmpdir(), 'fluxstack-paginas-'))
  mkdirSync(join(project, 'app/client/dist/rsc'), { recursive: true })
  writeFileSync(join(project, 'app/client/dist/rsc/index.js'), '')
  process.chdir(project)
  for (const method of ['log', 'error'] as const) vi.spyOn(console, method).mockImplementation(() => {})
})
afterEach(() => {
  process.chdir(start)
  rmSync(project, { recursive: true, force: true })
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

/** O processo que gera as páginas termina assim. */
const generatorEnds = (code: number, stderr: string) =>
  vi.stubGlobal('Bun', {
    spawn: () => ({
      stdout: new Blob([]).stream(),
      stderr: new Blob([stderr]).stream(),
      exited: Promise.resolve(code),
    }),
  })

it('falha ao gerar as páginas é falha do build, com o motivo', async () => {
  generatorEnds(1, '/blog: banco fora do ar')
  const result = await new FluxStackBuilder(fluxStackConfig).buildClient()
  expect(result).toMatchObject({ success: false, error: '/blog: banco fora do ar' })
})

// Com RSC_PRERENDER=false o build passava, e em produção todas as páginas respondiam 500 (FluxStackCore/FluxStack#165).
it("biblioteca de tela numa página do servidor: o build manda pôr 'use client', e não desligar a geração", () => {
  const hint = failureHint(
    "W.createContext is not a function. (In 'W.createContext(null)', 'W.createContext' is undefined)",
  )
  expect(hint).toContain("'use client'")
  expect(hint).not.toContain('RSC_PRERENDER')
  expect(failureHint('(0, x.createContext) is not a function')).toContain("'use client'")
  expect(failureHint('/blog: banco fora do ar')).toContain('RSC_PRERENDER=false')
})

it.each(['Configuration validation failed:', 'Configuração inválida:'])(
  'valor errado na configuração do projeto: o build manda corrigir o .env, e não desligar a geração (%s)',
  (title) => {
    const hint = failureHint(`${title}\n  - Field 'limite' (from MEU_LIMITE): expected a number`)
    expect(hint).toContain('.env')
    expect(hint).not.toContain('prerender')
    expect(hint).not.toContain('RSC_PRERENDER')
  },
)

describe('página cujo arquivo não carrega', () => {
  const CHART = new TypeError('W.createContext is not a function')
  const bundle = (brokenPages: Record<string, unknown>): RscBundle => ({
    default: async () => new Response('x'),
    prerenderPaths: async () => [],
    brokenPages,
  })
  const generate = (brokenPages: Record<string, unknown>) =>
    prerenderPages({ bundle: bundle(brokenPages), rscDir: project, ttl: 60, maxEntryBytes: 1000 })

  it('para o build e diz cada arquivo, com o que fazer', async () => {
    const error = await generate({ 'pages/vendas.tsx': CHART, 'pages/mapa.tsx': new Error('sem banco') }).catch(String)
    expect(error).toContain('pages/vendas.tsx: W.createContext is not a function')
    expect(error).toContain('pages/mapa.tsx: sem banco')
    expect(failureHint(String(error))).toContain("'use client'")
    const other = await generate({ 'pages/mapa.tsx': new Error('sem banco') }).catch(String)
    expect(failureHint(String(other))).toContain('dentro da função da página')
  })

  it('com RSC_PRERENDER=false: para pelo que nunca abriria, avisa do que pode ser só do build', async () => {
    await expect(checkPages(async () => bundle({ 'pages/vendas.tsx': CHART }))).rejects.toThrow('pages/vendas.tsx')
    expect(await checkPages(async () => bundle({ 'pages/mapa.tsx': new Error('sem banco') }))).toEqual([
      'pages/mapa.tsx não carregou aqui: sem banco',
    ])
    expect(await checkPages(() => Promise.reject(new Error('sem segredo')))).toEqual([
      'as páginas não foram conferidas: sem segredo',
    ])
    expect(await checkPages(() => new Promise(() => {}), 10)).toHaveLength(1)
  })
})
