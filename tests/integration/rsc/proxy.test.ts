// O `proxy` do projeto num servidor de verdade, em produção (tests/fixtures/proxy-server.ts): dois idiomas, páginas
// com cópia guardada, Server Actions, API e arquivos enviados.
import { randomBytes } from 'crypto'
import { connect } from 'net'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { startProductionServer, type ProductionServer } from '../../fixtures/production-server'

const FIXTURE = { entry: 'tests/fixtures/proxy-server.ts', pages: 'tests/fixtures/regras/pages' }

let server: ProductionServer
let base = ''
/** Cookies de um visitante que já tem o token, e de alguém que entrou. */
let anonymous = ''
let member = ''

const get = (path: string, init: RequestInit & { cookie?: string } = {}) =>
  fetch(base + path, { redirect: 'manual', ...init, headers: { cookie: init.cookie ?? anonymous, ...init.headers } })

/** O endereço como foi escrito: o `fetch` arrumaria `/x/../painel` antes de enviar. */
const raw = (path: string) =>
  new Promise<{ status: number; text: string; rule: string | undefined }>((resolve, reject) => {
    const { hostname, port } = new URL(base)
    let text = ''
    const socket = connect(Number(port), hostname, () =>
      socket.write(`GET ${path} HTTP/1.1\r\nHost: ${hostname}\r\nCookie: ${anonymous}\r\nConnection: close\r\n\r\n`),
    )
    socket.on('data', (chunk) => (text += chunk))
    socket.on('error', reject)
    socket.on('close', () => {
      const rule = /^x-regra: (.*)$/im.exec(text)?.[1]
      resolve({ status: Number(text.split(' ')[1]), text, rule: rule && decodeURIComponent(rule.trim()) })
    })
  })

beforeAll(async () => {
  server = await startProductionServer({}, FIXTURE)
  base = server.base
  anonymous = `XSRF-TOKEN=${server.csrf}`
  const name = `ana${randomBytes(4).toString('hex')}`
  const entered = await fetch(`${base}/api/auth/register`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-csrf-token': server.csrf, cookie: anonymous, origin: base },
    body: JSON.stringify({ name, email: `${name}@exemplo.com`, password: 'segredo123' }),
  })
  expect(entered.status).toBe(201)
  member = [anonymous, ...entered.headers.getSetCookie().map((cookie) => cookie.split(';')[0])].join('; ')
}, 240_000)
afterAll(() => server?.stop())

describe('o endereço que a regra vê', () => {
  it.each([
    '/painel',
    '/painel/',
    '/painel.rsc',
    '/painel/.rsc',
    '/painel/.',
    '/./painel',
    '/x/../painel',
    '/x/%2e%2e/painel',
    '/painel?a=1',
    '/painel.rsc?a=1',
    '/painel#x',
    '/en/painel',
    '/en/painel/',
    '/en/painel.rsc',
    '/en/../painel',
    '/%70ainel',
    '/%65n/painel',
    '/painel%2Ersc',
    '/x\\..\\painel',
  ])('%s é a área fechada, com o login pedido no mesmo idioma', async (path) => {
    const { status, text } = await raw(path)
    const login = /^\/(en|%65n)\/(?!\.\.)/.test(path) ? '/en/entrar' : '/entrar'
    expect(text).not.toContain('conteúdo do painel')
    expect([204, 307]).toContain(status)
    expect(text).toMatch(new RegExp(`^(location|x-rsc-redirect): ${login}\\r$`, 'im'))
  })

  it.each([
    ['/', '/ pt-BR'],
    ['/.rsc', '/ pt-BR'],
    ['/en', '/ en'],
    ['/en/', '/ en'],
    ['/en.rsc', '/ en'],
    ['/aberta', '/aberta pt-BR'],
    ['/en/aberta/', '/aberta en'],
    ['/aberta.rsc', '/aberta pt-BR'],
    ['/artigos/pre%C3%A7os', '/artigos/preços pt-BR'],
    ['/artigos/pre%c3%a7os.rsc', '/artigos/preços pt-BR'],
    ['/en/artigos/a%2Fb', '/artigos/a%2Fb en'],
    ['/artigos/next.js', '/artigos/next.js pt-BR'],
    ['/en/artigos/next.js.rsc', '/artigos/next.js en'],
    ['/docs/a/b/', '/docs/a/b pt-BR'],
    ['/docs//a///b', '/docs/a/b pt-BR'],
    ['/api/area/x/', '/api/area/x -'],
    ['/api/area/%70ainel', '/api/area/painel -'],
    ['/feed.xml', '/feed.xml -'],
  ])('%s abre, e a regra vê %s', async (path, seen) => {
    const { status, rule } = await raw(path)
    expect(status).toBe(200)
    expect(rule).toBe(`GET ${seen}`)
  })

  // `/painel.parts.rsc` traz as partes pessoais de `/painel`: é a mesma página, e a regra dela vale.
  it('pedido só das partes pessoais: a regra vê a página', async () => {
    const parts = { 'x-rsc-parts': '1' }
    for (const [address, seen] of [
      ['/aberta.parts.rsc', '/aberta pt-BR'],
      ['/en/aberta.parts.rsc?a=1', '/aberta en'],
      ['/.parts.rsc', '/ pt-BR'],
    ]) {
      const rule = (await get(address!, { headers: parts })).headers.get('x-regra')
      expect([address, rule && decodeURIComponent(rule)]).toEqual([address, `GET ${seen}`])
    }
    // Sem o header é um endereço qualquer, e não abre a página.
    expect(decodeURIComponent((await get('/aberta.parts.rsc')).headers.get('x-regra') ?? '')).toBe(
      'GET /aberta.parts pt-BR',
    )
  })

  it('arquivo enviado: a regra vê o arquivo que seria entregue', async () => {
    expect((await raw('/api/uploads/fotos/a.txt')).text).toContain('arquivo de fotos')
    for (const path of [
      'privado/a.txt',
      'privado%2Fa.txt',
      '%70rivado/a.txt',
      'fotos/../privado/a.txt',
      'fotos%2F..%2Fprivado%2Fa.txt',
      'fotos/..%2Fprivado/a.txt',
      '/privado/a.txt',
    ]) {
      const { status, text } = await raw(`/api/uploads/${path}`)
      expect([path, status]).toEqual([path, 307])
      expect(text).not.toContain('arquivo de privado')
    }
    // Outra escrita do mesmo nome, que o Windows e o macOS aceitam: a regra não a reconhece, e o arquivo não sai.
    for (const path of ['PRIVADO/a.txt', 'privado::$INDEX_ALLOCATION/a.txt', 'PRIVAD~1/a.txt']) {
      const { status, text } = await raw(`/api/uploads/${path}`)
      expect([path, status]).toEqual([path, 404])
      expect(text).not.toContain('arquivo de privado')
    }
    // Pelo caminho completo no disco.
    const full = `${server.dir.replaceAll('\\', '/')}/uploads/privado/a.txt`
    expect((await raw(`/api/uploads/${encodeURIComponent(full)}`)).text).not.toContain('arquivo de privado')
    const mine = await get('/api/uploads/privado/a.txt', { cookie: member })
    expect(await mine.text()).toBe('arquivo de privado')
    // O navegador e o CDN não a entregam depois que a pessoa sai.
    expect(mine.headers.get('cache-control')).toBe('private, no-cache')
  })
})

it('o primeiro pedido, antes de as páginas carregarem, já conhece os idiomas', async () => {
  const cold = await startProductionServer({ RSC_CACHE_ENABLED: 'false' }, FIXTURE)
  const response = await fetch(`${cold.base}/en/painel`, { redirect: 'manual' }).finally(() => cold.stop())
  expect([response.status, response.headers.get('location')]).toEqual([307, '/en/entrar'])
}, 240_000)

describe('com o cache de página', () => {
  it('a cópia guardada não fura a regra, e o resultado dela não é guardado', async () => {
    for (let round = 0; round < 3; round++) {
      for (const path of ['/painel', '/painel.rsc', '/en/painel']) {
        const inside = await get(path, { cookie: member })
        expect([path, inside.status]).toEqual([path, 200])
        expect(await inside.text()).toContain('conteúdo do painel')
        // Deixou passar porque é ela: um CDN não pode entregar a cópia a outra pessoa.
        expect(inside.headers.get('cache-control')).toMatch(/^private/)
        expect(inside.headers.get('cdn-cache-control')).toBeNull()

        const outside = await get(path)
        expect([path, outside.status]).toEqual([path, path.endsWith('.rsc') ? 204 : 307])
        expect(outside.headers.get('cache-control')).toBe('private, no-store')
        expect(await outside.text()).toBe('')
      }
    }
  })

  it('304: quem saiu não recebe a confirmação da cópia que tem', async () => {
    const etag = (await get('/painel', { cookie: member })).headers.get('etag') ?? ''
    expect(etag).not.toBe('')
    expect((await get('/painel', { cookie: member, headers: { 'if-none-match': etag } })).status).toBe(304)
    expect((await get('/painel', { headers: { 'if-none-match': etag } })).status).toBe(307)
  })

  it('página que a regra deixa passar para todos continua pública', async () => {
    const { headers } = await get('/entrar')
    expect(headers.get('cache-control')).toMatch(/^public/)
    expect(headers.get('cdn-cache-control')).toBe('public, max-age=600')
    expect(headers.get('x-frame-options')).toBe('DENY')
  })
})

describe('Server Actions', () => {
  const ids: Record<string, string> = {}
  const send = (path: string, action: string, cookie = anonymous) =>
    get(path, {
      method: 'POST',
      cookie,
      body: '[]',
      headers: {
        'content-type': 'text/plain',
        'x-rsc-action': ids[action] ?? '',
        'x-csrf-token': server.csrf,
        origin: base,
      },
    })
  const submit = (path: string, action: string) => {
    const body = new FormData()
    body.set(`$ACTION_ID_${ids[action]}`, '')
    return get(path, { method: 'POST', body, headers: { origin: base } })
  }
  const runs = (action: string) => server.output().split(`EXECUTOU ${action}\n`).length - 1

  beforeAll(async () => {
    const html = await (await get('/painel', { cookie: member })).text()
    for (const [, form = ''] of html.matchAll(/<form (.*?)<\/form>/g)) {
      ids[/data-acao="([^"]+)"/.exec(form)?.[1] ?? ''] = /\$ACTION_ID_([^"]+)"/.exec(form)?.[1] ?? ''
    }
    expect(Object.values(ids).filter(Boolean)).toHaveLength(3)
  })

  it('enviada para a área fechada: vai para o login sem executar', async () => {
    const call = await send('/en/painel.rsc', 'nao-confere')
    expect([call.status, call.headers.get('x-rsc-redirect')]).toEqual([204, '/en/entrar'])
    // Um 307 faria o navegador repetir o envio na tela de login.
    const form = await submit('/painel', 'nao-confere')
    expect([form.status, form.headers.get('location')]).toEqual([303, '/entrar'])
    expect(runs('wipeUnchecked')).toBe(0)
  })

  it('a da área fechada, enviada para um endereço aberto: só a conferência dentro dela protege', async () => {
    for (const path of ['/aberta', '/aberta.rsc', '/', '/en/aberta']) await send(path, 'confere')
    await submit('/aberta', 'confere')
    expect(runs('wipe')).toBe(0)
    // A que confia na regra do endereço executa para qualquer pessoa. Está no guia.
    expect((await send('/aberta.rsc', 'nao-confere')).status).toBe(200)
    expect(runs('wipeUnchecked')).toBe(1)
    // E a que confere funciona para quem entrou.
    expect((await send('/aberta.rsc', 'confere', member)).status).toBe(200)
    expect(runs('wipe')).toBe(1)
  })

  it('redirect() de uma ação para a área fechada: a página não vem junto, passa pela regra', async () => {
    const reply = await send('/aberta.rsc', 'leva-ao-painel')
    expect(await reply.text()).not.toContain('conteúdo do painel')
    expect([reply.status, reply.headers.get('x-rsc-redirect')]).toEqual([204, '/painel'])
  })
})

describe('respostas', () => {
  it('redirect: status, query, outro site e navegação', async () => {
    const old = await get('/antigo')
    expect([old.status, old.headers.get('location')]).toEqual([308, '/aberta?de=antigo'])
    expect((await get('/en/antigo.rsc')).headers.get('x-rsc-redirect')).toBe('/en/aberta?de=antigo')
    expect((await get('/fora')).headers.get('location')).toBe('https://outro.com/x')
    const api = await get('/api/fechada')
    expect([api.status, api.headers.get('location')]).toEqual([307, '/entrar'])
    const mine = await get('/api/fechada', { cookie: member })
    expect(await mine.json()).toEqual({ ok: true })
    // A rota não disse nada sobre cache, e a resposta é de quem entrou.
    expect(mine.headers.get('cache-control')).toBe('private, no-store')
  })

  it('uma Response responde no lugar, e ninguém a guarda', async () => {
    const response = await get('/manutencao')
    expect([response.status, await response.text()]).toEqual([503, 'Voltamos já'])
    expect(response.headers.get('cache-control')).toBe('private, no-store')
    expect(await (await get('/entrar?ip=1', { headers: { 'x-fluxstack-visitor-ip': '6.6.6.6' } })).text()).toMatch(
      /127.0.0.1$/,
    )
  })

  it('regra que quebra, ou que não devolve nada, não deixa ninguém passar', async () => {
    for (const path of ['/quebra', '/quebra.rsc', '/esqueceu']) expect((await get(path)).status).toBe(500)
    expect(server.output()).toContain('regra quebrada')
    expect(server.output()).toContain('a regra não devolveu nada')
  })

  it('headers de next() em página, .rsc, API, 404 e HEAD, uma vez só', async () => {
    for (const path of ['/aberta', '/aberta.rsc', '/api/health', '/api/nao-existe', '/nao-existe', '/feed.xml']) {
      const response = await get(path)
      expect([path, response.headers.get('x-frame-options')]).toEqual([path, 'DENY'])
    }
    const head = await get('/aberta', { method: 'HEAD' })
    expect(head.status).toBe(200)
    expect(decodeURIComponent(head.headers.get('x-regra') ?? '')).toBe('HEAD /aberta pt-BR')
    expect((await get('/painel', { method: 'HEAD' })).status).toBe(307)
  })

  it('Cache-Control da regra vale na página pública, e não abre o que é privado', async () => {
    await get('/aberta')
    expect((await get('/aberta')).headers.get('cache-control')).toBe('public, s-maxage=5')
    const reserved = await get('/api/reservada')
    expect(reserved.headers.get('cache-control')).toBe('private, no-store')
    expect(reserved.headers.get('set-cookie')).toBe('visto=1; Path=/')
  })

  it('arquivos do build não passam pela regra', async () => {
    const asset = /\/assets\/[^"]+\.js/.exec(await (await get('/aberta')).text())?.[0] ?? ''
    const response = await get(asset)
    expect(response.status).toBe(200)
    expect(response.headers.get('x-regra')).toBeNull()
  })
})
