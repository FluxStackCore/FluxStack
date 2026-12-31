// Uma página não derruba nem pesa nas outras: faz um build de verdade e abre cada uma.
import { execFileSync } from 'child_process'
import { mkdirSync, mkdtempSync, rmSync } from 'fs'
import { join, resolve } from 'path'
import { pathToFileURL } from 'url'
import { afterAll, beforeAll, expect, it } from 'vitest'

const ROOT = resolve(__dirname, '../../../..')
const CACHE = join(ROOT, 'node_modules', '.cache')
let out: string
let pages: Record<string, { status: number; html: string }>

const run = (command: string, ...args: string[]) =>
  execFileSync(command, args, {
    cwd: ROOT,
    encoding: 'utf8',
    stdio: 'pipe',
    env: {
      ...process.env,
      NODE_ENV: 'production',
      RSC_ENABLED: 'true',
      FLUXSTACK_PAGES_DIR: 'tests/fixtures/isolamento/pages',
    },
  })

beforeAll(() => {
  // Dentro do projeto: o Node procura os pacotes a partir do arquivo.
  mkdirSync(CACHE, { recursive: true })
  out = mkdtempSync(join(CACHE, 'isolamento-'))
  run('bun', 'tests/fixtures/build-pages.ts', out)
  const result = run('bun', 'tests/fixtures/render-pages.ts', out, '/', '/pesada', '/anonima', '/mapa', '/grafico')
  pages = (JSON.parse(result.split('@@')[1] ?? '') as { pages: typeof pages }).pages
}, 120_000)
afterAll(() => rmSync(out, { recursive: true, force: true }))

const styles = (path: string) => [
  ...new Set(
    [...(pages[path]?.html ?? '').matchAll(/href="\/assets\/([^"]+)-[\w-]{8}\.css"/g)].map(([, name]) => name),
  ),
]

it('o CSS de uma página só vai nela, depois do da moldura', () => {
  expect(styles('/')).toEqual(['index', '_layout'])
  expect(styles('/pesada')).toEqual(['index', '_layout', 'pesada'])
})

it('vale também para `export default () => ...` e para o CSS que um arquivo auxiliar importa', () => {
  expect(styles('/anonima')).toEqual(['index', '_layout', 'anonima'])
})

it('página que não carrega responde 500 sozinha', () => {
  expect(pages['/grafico']?.status).toBe(500)
  // A tela de erro do projeto, que é 'use client', é reconhecida e desenhada.
  expect(pages['/grafico']?.html).toContain('da-falha')
  expect([pages['/'], pages['/pesada'], pages['/mapa']].map((page) => page?.status)).toEqual([200, 200, 200])
})

it('página que importa a tabela de rotas não trava o servidor ao ligar', () => {
  expect(pages['/mapa']?.html).toContain('/ /anonima /grafico /mapa /pesada')
  // O Bun tolera um ciclo com `await` no topo; o Node segue a regra e sai com o código 13.
  const load = `await import(${JSON.stringify(pathToFileURL(join(out, 'rsc', 'index.js')).href)}); process.exit(0)`
  expect(() => run('node', '--input-type=module', '--eval', load)).not.toThrow()
})
