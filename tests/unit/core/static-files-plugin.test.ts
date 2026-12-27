// @vitest-environment node
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterAll, beforeAll, expect, it, vi } from 'vitest'

const dir = mkdtempSync(join(tmpdir(), 'fluxstack-static-'))
vi.mock('@config', () => ({
  pluginsConfig: {
    staticFilesEnabled: true,
    staticPublicDir: join(dir, 'public'),
    staticUploadsDir: join(dir, 'uploads'),
    staticCacheMaxAge: 60,
    staticEnablePublic: true,
    staticEnableUploads: true,
  },
}))

const routes = new Map<string, (context: unknown) => Promise<unknown>>()
const get = async (route: string, path: string) => {
  const set = { status: 200, headers: {} as Record<string, string> }
  await routes.get(route)!({ params: { '*': path }, set, request: new Request('http://localhost/') })
  return set
}

beforeAll(async () => {
  for (const [path, text] of [
    ['public/logo.txt', 'ok'],
    ['public/.env', 'SEGREDO=1'],
    ['public/.git/config', 'x'],
    ['public-privado/dados.txt', 'x'],
    ['uploads/foto.png', 'x'],
    ['uploads/pagina.html', '<script>'],
    ['uploads/pagina.xhtml', '<script>'],
    ['public/pagina.html', 'ok'],
  ] as const) {
    mkdirSync(join(dir, path, '..'), { recursive: true })
    writeFileSync(join(dir, path), text)
  }
  const { stat } = await import('fs/promises')
  vi.stubGlobal('Bun', {
    ...globalThis.Bun,
    file: (path: string) => ({ stat: () => stat(path), lastModified: 1, type: '' }),
  })
  const { staticFilesPlugin } = await import('@core/server/plugins/static-files-plugin')
  await staticFilesPlugin.setup!({
    app: { get: (path: string, handler: (context: unknown) => Promise<unknown>) => routes.set(path, handler) },
    logger: { debug() {} },
  } as never)
})
afterAll(() => {
  vi.unstubAllGlobals()
  rmSync(dir, { recursive: true, force: true })
})

it('serve arquivos públicos e recusa ocultos e pastas vizinhas', async () => {
  expect((await get('/api/static/*', 'logo.txt')).status).toBe(200)
  for (const path of ['.env', '.git/config', '../public-privado/dados.txt', '../uploads/foto.png']) {
    expect((await get('/api/static/*', path)).status, path).toBeGreaterThanOrEqual(400)
  }
})

it('página enviada por usuário é baixada, nunca aberta no endereço do site', async () => {
  for (const path of ['pagina.html', 'pagina.xhtml']) {
    expect((await get('/api/uploads/*', path)).headers['content-disposition'], path).toContain('attachment')
  }
  expect((await get('/api/uploads/*', 'foto.png')).headers['content-disposition']).toBeUndefined()
  expect((await get('/api/static/*', 'pagina.html')).headers['content-disposition']).toBeUndefined()
})
