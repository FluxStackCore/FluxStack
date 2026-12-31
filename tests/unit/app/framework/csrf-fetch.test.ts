// @vitest-environment jsdom
// O token CSRF vai em todo `fetch` que grava neste site, também no de quem o guardou cedo.
import { beforeEach, expect, it, vi } from 'vitest'

const sent = vi.fn((_input: RequestInfo | URL, _init?: RequestInit) => Promise.resolve(new Response()))
const tokenOf = () => {
  const [input, init] = sent.mock.lastCall ?? []
  const headers = init?.headers ?? (input instanceof Request ? input.headers : undefined)
  return new Headers(headers).get('x-csrf-token')
}

beforeEach(async () => {
  vi.resetModules()
  window.fetch = sent as unknown as typeof fetch
  // biome-ignore lint/suspicious/noDocumentCookie: é o cookie que o servidor manda com a página
  document.cookie = 'XSRF-TOKEN=abc'
  await import('@client/src/framework/csrf-fetch')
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
