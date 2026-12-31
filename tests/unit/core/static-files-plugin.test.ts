// @vitest-environment node
import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterAll, beforeAll, expect, it, vi } from 'vitest'

const dir = mkdtempSync(join(tmpdir(), 'fluxstack-static-'))
vi.mock('@core/config/system/index', () => ({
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
const get = async (route: string, path: string, headers: Record<string, string> = {}) => {
  const set = { status: 200, headers: {} as Record<string, string> }
  await routes.get(route)!({ params: { '*': path }, set, request: new Request('http://localhost/', { headers }) })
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
    ['uploads/página 1.html', '<script>'],
    ['public/pagina.html', 'ok'],
    ['public/foto nova.png', 'x'],
    ['public/ação 100%.png', 'x'],
    ['uploads/relatório.png', 'x'],
    ['public/privado/a.txt', 'x'],
    ['uploads/privado/a.txt', 'x'],
    ['fora/foto.png', 'x'],
    ['fora/.env', 'SEGREDO=1'],
  ] as const) {
    mkdirSync(join(dir, path, '..'), { recursive: true })
    writeFileSync(join(dir, path), text)
  }
  symlinkSync(join(dir, 'fora'), join(dir, 'public', 'midia'), 'junction')
  const { stat } = await import('fs/promises')
  vi.stubGlobal('Bun', {
    ...globalThis.Bun,
    file: (path: string) => ({ stat: () => stat(path), lastModified: 1_700_000_000_500, type: '' }),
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
  // Header só aceita ASCII: com o acento cru, o servidor responderia 500.
  const header = (await get('/api/uploads/*', 'página 1.html')).headers['content-disposition'] ?? ''
  expect(new Headers({ x: header }).get('x')).toContain("filename*=UTF-8''p%C3%A1gina%201.html")
  expect(header).toMatch(/^[\x20-\x7e]+$/)
  expect((await get('/api/static/*', 'pagina.html')).headers['content-disposition']).toBeUndefined()
})

it('nome com espaço, acento ou % é encontrado pelo endereço codificado', async () => {
  for (const name of ['foto nova.png', 'ação 100%.png']) {
    expect((await get('/api/static/*', encodeURIComponent(name))).status, name).toBe(200)
  }
  expect((await get('/api/uploads/*', encodeURIComponent('relatório.png'))).status).toBe(200)
})

it('decodificar não abre caminho para fora nem para ocultos', async () => {
  for (const path of [
    '%2eenv',
    '%252eenv',
    '%2e%2e/uploads/foto.png',
    '..%2fuploads%2ffoto.png',
    '%252e%252e%252fuploads%252ffoto.png',
    '..%5cuploads%5cfoto.png',
    'logo.txt%00',
    'logo%',
    'midia/%2eenv',
    'midia/..%2f..%2f.env',
  ]) {
    expect((await get('/api/static/*', path)).status, path).toBeGreaterThanOrEqual(400)
  }
})

it('pasta pública que é um link continua servida', async () => {
  expect((await get('/api/static/*', 'midia/foto.png')).status).toBe(200)
})

// O Windows dá um segundo nome, curto, a cada arquivo (quando o disco tem isso ligado).
it.runIf(process.platform === 'win32')('nome curto do Windows não alcança arquivo oculto', async (test) => {
  if (!existsSync(join(dir, 'public', 'ENV~1'))) test.skip()
  for (const path of ['ENV~1', 'GIT~1/config', 'env%7E1', 'midia/ENV~1']) {
    expect((await get('/api/static/*', path)).status, path).toBe(404)
  }
})

// Outra escrita do mesmo arquivo passaria por uma regra do `proxy` feita para `privado`.
it('só abre com o nome exato que está no disco, também atrás de um link', async () => {
  for (const route of ['/api/static/*', '/api/uploads/*']) {
    expect((await get(route, 'privado/a.txt')).status).toBe(200)
    for (const path of [
      'PRIVADO/a.txt',
      'Privado/a.txt',
      'privado/A.TXT',
      'privado/a.txt::$DATA',
      'privado::$INDEX_ALLOCATION/a.txt',
      'privado:$I30:$INDEX_ALLOCATION/a.txt',
      'privado/a.txt.',
      'privado/a.txt%20',
      'privado./a.txt',
      'privado%20/a.txt',
      'PRIVAD~1/a.txt',
      'privado%5Ca.txt',
    ]) {
      expect((await get(route, path)).status, `${route} ${path}`).toBeGreaterThanOrEqual(400)
    }
  }
  for (const path of ['MIDIA/foto.png', 'midia/FOTO.PNG', 'Midia/foto.png']) {
    expect((await get('/api/static/*', path)).status, path).toBe(404)
  }
})

it('If-Modified-Since com a data que o servidor mandou responde 304', async () => {
  const date = (await get('/api/static/*', 'logo.txt')).headers['last-modified']!
  expect((await get('/api/static/*', 'logo.txt', { 'if-modified-since': date })).status).toBe(304)
  const before = new Date(Date.parse(date) - 1000).toUTCString()
  expect((await get('/api/static/*', 'logo.txt', { 'if-modified-since': before })).status).toBe(200)
})
