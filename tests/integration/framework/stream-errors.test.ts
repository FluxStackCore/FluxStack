// Resposta enviada aos poucos: o erro no meio é registrado, e quem baixa fica sabendo que faltou parte.
import { spawn, type ChildProcess } from 'child_process'
import { afterAll, beforeAll, expect, it, vi } from 'vitest'

let server: ChildProcess
let ours = ''
let plain = ''
beforeAll(async () => {
  server = spawn('bun', ['tests/fixtures/stream-server.ts'], { env: { ...process.env, NODE_ENV: 'production' } })
  let output = ''
  await new Promise<void>((resolve, reject) => {
    const listen = (chunk: Buffer) => {
      output += chunk
      const ports = /PRONTO (\d+) (\d+)/.exec(output)
      if (!ports) return
      ;[ours, plain] = [`http://127.0.0.1:${ports[1]}`, `http://127.0.0.1:${ports[2]}`]
      resolve()
    }
    server.stdout?.on('data', listen)
    server.stderr?.on('data', listen)
    server.once('exit', (code) => reject(new Error(`saiu com ${code}: ${output}`)))
  })
})
afterAll(() => void server.kill())

const seen = async (): Promise<string[]> => (await fetch(`${ours}/visto`)).json()

it.each(['/gerador', '/funcao', '/sincrono', '/stream'])('%s: erro no meio derruba a conexão', async (path) => {
  // Sem pausa antes do erro, a queda pode chegar antes de o `fetch` ler o cabeçalho: quem baixa também fica sabendo.
  const response = await fetch(ours + path).catch(() => null)
  if (response) {
    expect(response.status).toBe(200)
    await expect(response.text()).rejects.toThrow()
  }
  expect(await seen()).toEqual([`route ${path} 12 quebrou no meio`])
})

it('erro antes do primeiro pedaço é um 500 comum, registrado uma vez', async () => {
  const response = await fetch(`${ours}/antes`)
  expect(response.status).toBe(500)
  expect(await response.json()).toMatchObject({ success: false, error: 'INTERNAL_SERVER_ERROR' })
  expect(await seen()).toEqual(['route /antes 12 quebrou antes'])
})

// Quem formata é o Elysia. Se um dia o guarda passar a mexer nisso, aparece aqui.
it.each([
  '/texto',
  '/cookies',
  '/objetos',
  '/binario',
  '/sse',
  '/sse-no-gerador',
  '/cabecalho-sse',
  '/stream-certo',
  '/vazio',
  '/schema',
])('%s: sem erro, sai igual ao do Elysia sozinho', async (path) => {
  const [guarded, elysia] = await Promise.all([fetch(ours + path), fetch(plain + path)])
  expect(guarded.status).toBe(elysia.status)
  const skipped = new Set(['date', 'set-cookie'])
  for (const [name, value] of elysia.headers)
    if (!skipped.has(name)) expect([name, guarded.headers.get(name)]).toEqual([name, value])
  expect(guarded.headers.getSetCookie()).toEqual(elysia.headers.getSetCookie())
  const body = Buffer.from(await guarded.arrayBuffer())
  expect(body).toEqual(Buffer.from(await elysia.arrayBuffer()))
  expect(body.toString()).not.toContain('segredo-123')
  expect(await seen()).toEqual([])
})

it('quem baixa vai embora: a rota para, e isso não é erro', async () => {
  const visitor = new AbortController()
  const reader = (await fetch(`${ours}/longa`, { signal: visitor.signal })).body!.getReader()
  await reader.read()
  visitor.abort()
  await vi.waitFor(async () => expect(await seen()).toEqual(['parou']), 5000)
})

it('`after()` roda quando o envio começa', async () => {
  expect(await (await fetch(`${ours}/com-after`)).text()).toBe('umdepois')
  expect(await seen()).toEqual(['depois'])
})
