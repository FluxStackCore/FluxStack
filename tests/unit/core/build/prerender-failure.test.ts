// Página que não pôde ser gerada derruba o build: sem isto, um deploy sairia sem ela e sem aviso.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { fluxStackConfig } from '@config'
import { FluxStackBuilder } from '@core/build'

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
