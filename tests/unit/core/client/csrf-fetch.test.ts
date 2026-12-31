// @vitest-environment jsdom
// O token CSRF vai em todo `fetch` que grava neste site, também no de quem o guardou cedo.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const sent = vi.fn((_input: RequestInfo | URL, _init?: RequestInit) => Promise.resolve(new Response()))
const tokenOf = () => {
  const [input, init] = sent.mock.lastCall ?? []
  const headers = init?.headers ?? (input instanceof Request ? input.headers : undefined)
  return new Headers(headers).get('x-csrf-token')
}

const setCookie = (cookie: string) => {
  // biome-ignore lint/suspicious/noDocumentCookie: é o cookie que o servidor manda
  document.cookie = cookie
}

beforeEach(async () => {
  vi.resetModules()
  sent.mockReset().mockImplementation(async () => new Response())
  window.fetch = sent as unknown as typeof fetch
  setCookie('XSRF-TOKEN=abc')
  await import('@core/client/csrf-fetch')
})

const HERE = window.location.origin

it.each([
  ['POST', '/api/x', { method: 'POST' }],
  ['minúsculo', '/api/x', { method: 'delete' }],
  ['URL', new URL('/api/x', HERE), { method: 'PUT' }],
  ['Request', new Request(`${HERE}/api/x`, { method: 'PATCH' }), undefined],
])('grava neste site (%s): leva o token', async (_name, input, init) => {
  await window.fetch(input, init)
  expect(tokenOf()).toBe('abc')
})

it.each([
  ['só lê', '/api/x', undefined],
  ['outro site', 'https://exemplo.com/api', { method: 'POST' }],
  ['outro site, sem o protocolo', '//exemplo.com/api', { method: 'POST' }],
  ['endereço inválido', 'http://[', { method: 'POST' }],
])('%s: nada muda', async (_name, input, init) => {
  await window.fetch(input, init)
  expect(sent).toHaveBeenLastCalledWith(input, init)
})

it('mantém os outros headers, os do Request também, e o token que já veio', async () => {
  await window.fetch(new Request(`${HERE}/a`, { method: 'POST', headers: { 'x-meu': '1' } }))
  expect(new Headers(sent.mock.lastCall?.[1]?.headers).get('x-meu')).toBe('1')
  await window.fetch('/a', { method: 'POST', headers: { 'X-CSRF-Token': 'outro' } })
  expect(tokenOf()).toBe('outro')
})

describe('sem o cookie na página (SPA, cookie apagado ou com outro nome)', () => {
  const asked = () => sent.mock.calls.filter(([input]) => input === '/api/__csrf').length
  /** O servidor: `/api/__csrf` grava o cookie `name` e devolve o token. */
  const serverGives = (name: string, token: string) =>
    sent.mockImplementation(async (input) => {
      if (input !== '/api/__csrf') return new Response()
      if (token) setCookie(`${name}=${token}`)
      return Response.json({ token })
    })
  beforeEach(() => setCookie('XSRF-TOKEN=; max-age=0'))
  afterEach(() => setCookie('MEU=; max-age=0'))

  it('pede o token uma vez, também com duas gravações juntas', async () => {
    serverGives('XSRF-TOKEN', 'novo')
    await Promise.all([window.fetch('/a', { method: 'POST' }), window.fetch('/b', { method: 'POST' })])
    expect(tokenOf()).toBe('novo')
    await window.fetch('/c', { method: 'POST' })
    expect(tokenOf()).toBe('novo')
    expect(asked()).toBe(1)
  })

  it('CSRF_COOKIE_NAME mudado: descobre o nome e passa a ler o cookie', async () => {
    serverGives('MEU', 'x1')
    await window.fetch('/a', { method: 'POST' })
    expect(tokenOf()).toBe('x1')
    setCookie('MEU=x2')
    await window.fetch('/b', { method: 'POST' })
    expect(tokenOf()).toBe('x2')
    expect(asked()).toBe(1)
  })

  it('proteção desligada: grava sem token e não pergunta de novo', async () => {
    serverGives('', '')
    await window.fetch('/a', { method: 'POST' })
    await window.fetch('/b', { method: 'POST' })
    expect(sent).toHaveBeenLastCalledWith('/b', { method: 'POST' })
    expect(asked()).toBe(1)
  })

  it('sem rede ao pedir o token: tenta de novo na próxima gravação', async () => {
    sent.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    await window.fetch('/a', { method: 'POST' })
    serverGives('XSRF-TOKEN', 'novo')
    await window.fetch('/b', { method: 'POST' })
    expect(tokenOf()).toBe('novo')
  })

  it('ler e enviar pelo Live não pedem token', async () => {
    await window.fetch('/a')
    await window.fetch('/api/live/sse/send', { method: 'POST', headers: { 'X-Live-Session': 's' } })
    expect(asked()).toBe(0)
  })
})
