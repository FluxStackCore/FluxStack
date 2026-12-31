// Partes pessoais (`personal()`): o que o servidor monta para uma pessoa não pode chegar a outra nem entrar na cópia
// guardada da página. Servidor de verdade, em produção, com tests/fixtures/pages/vazamento/partes.tsx: 24 pedidos
// juntos por rodada, cada um com um segredo no cookie, na sessão, no `Authorization` ou na busca, e robôs sem nada.
// A página vence a cada segundo e é remontada enquanto as partes saem; há partes que demoram, falham, fazem
// redirect() e notFound(), leem dado guardado e chamam revalidateTag() da própria página.
import { randomBytes } from 'crypto'
import { createServer } from 'http'
import type { AddressInfo } from 'net'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { startProductionServer, type ProductionServer } from '../../fixtures/production-server'

const PAGE = '/vazamento/partes'
const CONTROL = '/vazamento/controle-partes'
const SECRET = /S\d+x[a-z0-9]{8}/g
const NO_STORE = 'private, no-store'
const PEOPLE = 24
const KINDS = ['anônimo', 'sessão', 'Authorization', 'robô'] as const
/** A página no HTML, a página na navegação e o pedido das partes. */
const FORMS = ['html', 'rsc', 'parts'] as const
const MODES = ['', 'lenta', 'falha', 'redirect', 'notfound', 'invalida'] as const

let server: ProductionServer
let base = ''
let csrf = ''

beforeAll(async () => {
  server = await startProductionServer()
  ;({ base, csrf } = server)
}, 240_000)
afterAll(() => server?.stop())

interface Visit {
  address: string
  kind: (typeof KINDS)[number]
  form: (typeof FORMS)[number]
  mode: (typeof MODES)[number]
  secret: string
  status: number
  cacheControl: string
  etag: string | null
  /** Segredos que vieram na resposta, no corpo ou nos headers. */
  seen: string[]
  /** Os que vieram no HTML fora de `<script>`: o que se lê sem JavaScript. */
  inMarkup: string[]
  text: string
  render: string | undefined
}

async function visit(path: string, i: number, round: number, origin = base): Promise<Visit> {
  const secret = `S${i}x${randomBytes(4).toString('hex')}`
  const kind = KINDS[i % KINDS.length]!
  const form = FORMS[(i + round) % FORMS.length]!
  const mode = MODES[(i + 2 * round) % MODES.length]!
  const robot = kind === 'robô'
  const headers: Record<string, string> = robot
    ? { 'user-agent': 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)' }
    : {
        cookie:
          `XSRF-TOKEN=${csrf}; nome=${secret}; modo=${mode}` +
          (kind === 'sessão' ? `; fluxstack_session=${secret}` : ''),
        ...(kind === 'Authorization' ? { authorization: `Bearer ${secret}` } : {}),
      }
  if (form === 'parts') headers['x-rsc-parts'] = '1'
  const suffix = { html: '', rsc: '.rsc', parts: '.parts.rsc' }[form]
  const address = path + suffix + (i % 2 && !robot ? `?de=${secret}` : '')
  const response = await fetch(origin + address, { headers })
  const text = await response.text()
  return {
    address: address.replace(secret, '…'),
    kind,
    form,
    mode,
    secret,
    status: response.status,
    cacheControl: response.headers.get('cache-control') ?? '',
    etag: response.headers.get('etag'),
    seen: (text + JSON.stringify([...response.headers])).match(SECRET) ?? [],
    inMarkup: text.replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, '').match(SECRET) ?? [],
    text,
    render: /render-(?:<!-- -->|",)?(\d+)/.exec(text)?.[1],
  }
}

/** Rodadas de 24 pedidos juntos, por `ms` e nunca menos de seis, com pausas que deixam a página vencer no meio. */
async function crowd(path: string, ms: number, origin = base): Promise<Visit[]> {
  const visits: Visit[] = []
  let round = 0
  for (const end = Date.now() + ms; Date.now() < end || round < 6; round++) {
    visits.push(...(await Promise.all(Array.from({ length: PEOPLE }, (_, i) => visit(path, i, round, origin)))))
    await new Promise((r) => setTimeout(r, 100 + Math.random() * 300))
  }
  return visits
}

/** O que cada pessoa recebeu que era de outra. */
const leaks = (visits: Visit[]) =>
  visits.flatMap(({ address, kind, secret, seen }) =>
    seen.filter((found) => found !== secret).map((found) => `${kind} em ${address} recebeu ${found}`),
  )

const brief = (visits: Visit[]) =>
  visits.map(({ address, kind, mode, status, cacheControl }) => ({ address, kind, mode, status, cacheControl }))

/** O que vale para toda carga na página com partes, direto no servidor ou atrás de um CDN. */
function expectNoLeak(visits: Visit[]) {
  expect(brief(visits.filter(({ status }) => status !== 200))).toEqual([])
  expect(leaks(visits)).toEqual([])

  const personal = visits.filter(({ form }) => form !== 'rsc')
  const known = personal.filter(({ kind }) => kind !== 'robô')
  // A parte foi mesmo montada para quem pediu, inclusive a que demora e a que divide o pedido com uma que falha.
  expect(brief(known.filter(({ seen, secret }) => !seen.includes(secret)))).toEqual([])
  // E a resposta que a leva não pode ser guardada por ninguém, nem virar 304.
  expect(brief(personal.filter(({ cacheControl, etag }) => cacheControl !== NO_STORE || etag !== null))).toEqual([])

  // A página em si (o que fica guardado e o que a navegação busca) não tem nada de ninguém, nem de quem pediu.
  const pages = visits.filter(({ form }) => form === 'rsc')
  expect(brief(pages.filter(({ seen }) => seen.length > 0))).toEqual([])
  // Sem JavaScript, e para um robô, o HTML mostra só o `fallback`, que é um link que funciona sozinho.
  const documents = visits.filter(({ form }) => form === 'html')
  expect(brief(documents.filter(({ inMarkup }) => inMarkup.length > 0))).toEqual([])
  expect(brief(documents.filter(({ text }) => !text.includes('<a href="/entrar" data-testid="espera">')))).toEqual([])
  expect(brief(visits.filter(({ kind, seen }) => kind === 'robô' && seen.length > 0))).toEqual([])
  // A mensagem do erro de uma parte fica no log do servidor.
  expect(brief(visits.filter(({ text }) => text.includes('parte quebrada')))).toEqual([])
}

it('ninguém recebe a parte de outra pessoa, e a página guardada sai sem ninguém', async () => {
  const visits = await crowd(PAGE, 6000)
  expect(visits.length).toBeGreaterThan(PEOPLE * 5)
  expectNoLeak(visits)

  // A página (.rsc) continua indo para o CDN, também para quem entrou.
  const pages = visits.filter(({ form }) => form === 'rsc')
  for (const { cacheControl } of pages) expect(cacheControl).toMatch(/^public, s-maxage=1, |^private, no-store$/)
  expect(pages.filter(({ cacheControl }) => cacheControl.startsWith('public')).length).toBeGreaterThan(pages.length / 2)

  // Venceu e foi invalidada durante a carga, e ainda assim foi montada bem menos vezes do que foi pedida.
  const renders = new Set(visits.filter(({ form }) => form !== 'parts').map(({ render }) => render))
  expect(renders.has(undefined)).toBe(false)
  expect(renders.size).toBeGreaterThan(2)
  expect(renders.size).toBeLessThan(visits.length / 4)

  // Cada modo de parte passou pelas três formas de pedido.
  for (const mode of MODES) {
    for (const form of FORMS)
      expect(visits.some((v) => v.mode === mode && v.form === form && v.kind !== 'robô')).toBe(true)
  }
  // A parte que falha, sai por redirect() ou notFound() não leva junto a outra parte do mesmo pedido.
  const risky = visits.filter(({ mode, kind, form }) => kind !== 'robô' && form !== 'rsc' && mode !== '')
  expect(brief(risky.filter(({ text }) => !text.includes('primeira')))).toEqual([])
  const whole = visits.filter(
    ({ mode, kind, form }) => kind !== 'robô' && form !== 'rsc' && !/falha|redir|notf/.test(mode),
  )
  expect(brief(whole.filter(({ text }) => !text.includes('inteira')))).toEqual([])
}, 90_000)

/**
 * O pior CDN possível: guarda tudo que sai `public`, pelo caminho, sem olhar cookie, `Vary` nem busca, e devolve
 * a quem pedir o mesmo caminho.
 */
async function startCdn(origin: string) {
  const copies = new Map<string, { status: number; headers: Record<string, string>; body: Buffer; until: number }>()
  let hits = 0
  const cdn = createServer((incoming, outgoing) => {
    void (async () => {
      const { pathname } = new URL(incoming.url ?? '/', origin)
      const copy = copies.get(pathname)
      if (copy && Date.now() < copy.until) {
        hits++
        outgoing.writeHead(copy.status, copy.headers).end(copy.body)
        return
      }
      const sent = Object.entries(incoming.headers).filter(([name]) => name !== 'host' && name !== 'connection')
      const response = await fetch(origin + incoming.url, { headers: sent as [string, string][], redirect: 'manual' })
      const body = Buffer.from(await response.arrayBuffer())
      const headers = Object.fromEntries(
        [...response.headers].filter(([name]) => !/^content-(encoding|length)$|^transfer-encoding$/.test(name)),
      )
      const maxAge = /^public\b.*\bs-maxage=(\d+)/.exec(headers['cache-control'] ?? '')?.[1]
      if (maxAge)
        copies.set(pathname, { status: response.status, headers, body, until: Date.now() + Number(maxAge) * 1000 })
      outgoing.writeHead(response.status, headers).end(body)
    })().catch(() => outgoing.writeHead(502).end())
  })
  await new Promise<void>((ready) => cdn.listen(0, '127.0.0.1', ready))
  return {
    base: `http://127.0.0.1:${(cdn.address() as AddressInfo).port}`,
    hits: () => hits,
    stop: () => new Promise((done) => cdn.close(done)),
  }
}

it('com um CDN na frente que guarda tudo que sai `public`: a parte de alguém nunca fica nele', async () => {
  const cdn = await startCdn(base)
  try {
    const visits = await crowd(PAGE, 4000, cdn.base)
    expectNoLeak(visits)
    // O CDN trabalha: a página da navegação sai dele. O pedido das partes, com endereço próprio, nunca.
    for (let i = 0; i < 20 && cdn.hits() === 0; i++) await fetch(`${cdn.base + PAGE}.rsc`)
    expect(cdn.hits()).toBeGreaterThan(0)
    const again = await Promise.all([0, 1, 2, 4, 5, 6].map((i) => visit(PAGE, i, 2 - (i % 3), cdn.base)))
    expect(again.map(({ form }) => form)).toEqual(Array(6).fill('parts'))
    expectNoLeak(again)
  } finally {
    await cdn.stop()
  }
}, 90_000)

it.each([
  ['parte pessoal de página guardada', '/vazamento/memo'],
  ['página com `cache = false`', '/vazamento/memo-propria'],
])(
  '`cache()` do React em %s: o que o render de uma pessoa memorizou não vai para `cached()`',
  async (_where, path) => {
    // O dado guardado vence a cada segundo: em várias rodadas, quem o calcula é sempre alguém que acabou de memorizar.
    const visits: Visit[] = []
    for (let round = 0; round < 12; round++) {
      // O HTML numa rodada e o pedido das partes na outra; o último pede a página da navegação.
      const form = (i: number) => (i === 9 ? 1 : round % 2 ? 2 : 0)
      const people = [0, 2, 4, 6, 8, 9].map((i) => visit(path, i, (form(i) + 3 - (i % 3)) % 3))
      visits.push(...(await Promise.all(people)))
      await new Promise((r) => setTimeout(r, 250))
    }
    expect(brief(visits.filter(({ status }) => status !== 200))).toEqual([])
    expect(leaks(visits)).toEqual([])
    // Cada um viu o próprio nome onde ele é montado, e o que é guardado para todos saiu sem ninguém.
    const own = visits.filter(({ form }) => (path.endsWith('/memo') ? form !== 'rsc' : form !== 'parts'))
    expect(brief(own.filter(({ text, secret }) => !text.includes(`eu=${secret}`)))).toEqual([])
    expect(visits.some(({ text }) => text.includes('sugestões de ninguém') && text.includes('trecho de ninguém'))).toBe(
      true,
    )
    if (path.endsWith('/memo')) {
      const pages = visits.filter(({ form }) => form === 'rsc')
      expect(pages.length).toBeGreaterThan(0)
      expect(brief(pages.filter(({ seen }) => seen.length > 0))).toEqual([])
    }
  },
  60_000,
)

it('controle: a parte que vaza de propósito é acusada pelo mesmo teste', async () => {
  const visits = await crowd(CONTROL, 1500)
  expect(leaks(visits).length).toBeGreaterThan(0)
  for (const { form, cacheControl } of visits) if (form !== 'rsc') expect(cacheControl).toBe(NO_STORE)
}, 60_000)

it('com login de verdade: cada conta recebe o próprio nome na parte, e a página, o de ninguém', async () => {
  async function account(name: string) {
    const register = await fetch(`${base}/api/auth/register`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-csrf-token': csrf, cookie: `XSRF-TOKEN=${csrf}`, origin: base },
      body: JSON.stringify({ name, email: `${name}@exemplo.com`, password: 'segredo123' }),
    })
    expect(register.status).toBe(201)
    const session = register.headers
      .getSetCookie()
      .map((cookie) => cookie.split(';')[0])
      .join('; ')
    return `XSRF-TOKEN=${csrf}; ${session}`
  }
  const names = [`Zuleica${randomBytes(4).toString('hex')}`, `Quiteria${randomBytes(4).toString('hex')}`]
  const cookies = [...(await Promise.all(names.map(account))), `XSRF-TOKEN=${csrf}`]
  const who = [...names, 'ninguém']

  for (const [suffix, extra] of [
    ['', {}],
    ['.parts.rsc', { 'x-rsc-parts': '1' }],
  ] as const) {
    const answers = await Promise.all(
      cookies.map(async (cookie) => {
        const response = await fetch(base + PAGE + suffix, { headers: { cookie, ...extra } })
        return { text: await response.text(), cacheControl: response.headers.get('cache-control') }
      }),
    )
    answers.forEach(({ text, cacheControl }, index) => {
      expect(cacheControl).toBe(NO_STORE)
      expect(text).toContain(`conta=${who[index]}`)
      for (const other of names) if (other !== who[index]) expect(text).not.toContain(other)
    })
  }
  for (const cookie of cookies) {
    const page = await fetch(`${base + PAGE}.rsc`, { headers: { cookie } })
    const text = await page.text()
    for (const name of names) expect(text).not.toContain(name)
    expect(text).not.toContain('conta=')
  }
}, 60_000)

it('o pedido das partes só vale com o header, e nunca escolhe o que montar', async () => {
  const cookie = `XSRF-TOKEN=${csrf}; nome=S1xabcdefgh`
  // Sem o header (um `<script src>` de outro site, um link colado): é só um endereço que não existe.
  const bare = await fetch(`${base + PAGE}.parts.rsc`, { headers: { cookie } })
  expect(bare.status).toBe(404)
  expect(await bare.text()).not.toContain('S1xabcdefgh')

  // Página sem parte e página que não existe: resposta vazia, sem erro.
  for (const path of ['/vazamento/compartilhada', '/vazamento/nao-existe']) {
    const response = await fetch(`${base + path}.parts.rsc`, { headers: { cookie, 'x-rsc-parts': '1' } })
    expect(response.status).toBe(200)
    expect(response.headers.get('cache-control')).toBe(NO_STORE)
    expect(await response.text()).not.toContain('S1xabcdefgh')
  }
}, 60_000)
