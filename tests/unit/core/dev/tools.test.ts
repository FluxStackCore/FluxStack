// Quem recebe os erros do dev, e quantas vezes eles são escritos.
import { EventEmitter } from 'node:events'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ViteDevServer } from 'vite'
import { createDevTools } from '@core/dev/tools'
import { EVENTS } from '@core/dev/types'
import { isLocalVisitor } from '@core/utils/local-visitor'
import { newScope, runInScope } from '@core/utils/request-scope'

afterEach(() => void vi.restoreAllMocks())

function setup() {
  const lines: string[] = []
  vi.spyOn(console, 'log').mockImplementation((text: string) => void lines.push(text))
  const ws = new EventEmitter()
  const watcher = new EventEmitter()
  const tools = createDevTools()
  tools.connect({ ws, watcher, environments: {} } as unknown as ViteDevServer)
  const open = (remoteAddress: string, headers: Record<string, string>) => {
    const received: { event: string; data: { page: string | null; errors: { message: string }[] } }[] = []
    const socket = Object.assign(new EventEmitter(), { send: (text: string) => received.push(JSON.parse(text)) })
    ws.emit('connection', socket, { socket: { remoteAddress }, headers })
    return { socket, received }
  }
  return { tools, lines, ws, watcher, open }
}

describe('quem está nesta máquina', () => {
  it.each([
    ['127.0.0.1', 'localhost:3000', null, true],
    ['::1', '[::1]:3000', null, true],
    ['::ffff:127.0.0.1', '127.0.0.1', null, true],
    ['192.168.0.7', '192.168.0.5:3000', null, false],
    // Quem chega pela rede pode escrever o `Host` que quiser.
    ['192.168.0.7', 'localhost:3000', null, false],
    // Túnel e proxy chegam por 127.0.0.1, com o endereço público no `Host` ou o visitante no header.
    ['127.0.0.1', 'meu.ngrok.app', null, false],
    ['127.0.0.1', 'localhost:3000', '203.0.113.9', false],
    ['127.0.0.1', 'localhost.evil.com', null, false],
    [undefined, 'localhost', null, false],
  ])('%s com Host %s: %s', (address, host, forwarded, expected) => {
    expect(isLocalVisitor(address, host, forwarded)).toBe(expected)
  })
})

it('os erros só vão para as abas desta máquina', () => {
  const { tools, open } = setup()
  const mine = open('::1', { host: 'localhost:5173' })
  const theirs = open('192.168.0.7', { host: '192.168.0.5:5173' })
  tools.report(new Error('senha-do-banco'), { source: 'route', name: '/api/x' })
  expect(mine.received[0]?.data.errors[0]?.message).toBe('senha-do-banco')
  expect(theirs.received).toEqual([])
})

it('um erro "do navegador" mandado por outra máquina é ignorado', () => {
  const { ws, open, lines } = setup()
  const { socket } = open('192.168.0.7', { host: '192.168.0.5:5173' })
  ws.emit(EVENTS.browserError, { name: 'Error', message: 'linha falsa', stack: '', page: '/' }, { socket })
  expect(lines).toEqual([])
})

it('o mesmo erro sai inteiro uma vez; depois, uma linha', () => {
  vi.useFakeTimers()
  const { tools, lines } = setup()
  const fail = () => tools.report(Object.assign(new Error('caiu'), { stack: '' }), { source: 'route', name: '/api/x' })
  fail()
  fail() // o Vite e o pedido contam o mesmo acontecimento
  expect(lines).toHaveLength(1)
  vi.advanceTimersByTime(10_000)
  fail()
  expect(lines).toHaveLength(2)
  expect(lines[1]).toContain('De novo: caiu')
  vi.useRealTimers()
})

it('salvar um arquivo limpa a tela e pede à página que tente de novo', () => {
  const { tools, watcher, open } = setup()
  const { received } = open('::1', { host: 'localhost:5173' })
  watcher.emit('change', 'a.ts')
  expect(received).toEqual([])
  tools.report(new Error('caiu'), { source: 'route', name: '/api/x' })
  watcher.emit('change', 'a.ts')
  expect(received.map(({ event }) => event)).toEqual([EVENTS.show, EVENTS.show, EVENTS.retry])
  expect(received[1]?.data.errors).toEqual([])
})

it('o erro da API aparece na página que a chamou', () => {
  const { tools, open } = setup()
  const { received } = open('::1', { host: 'localhost:5173' })
  runInScope(newScope(), () => {
    const headers = { referer: 'http://localhost:3000/pedidos?x=1' }
    tools.began(new Request('http://localhost:3000/api/pedidos', { headers }), true)
    tools.report(new Error('caiu'), { source: 'route', name: '/api/pedidos' })
  })
  expect(received[0]?.data.page).toBe('/pedidos')
})

it('um pedido por linha, sem os do framework, e com o motivo da recusa', () => {
  const { tools, lines } = setup()
  tools.request('POST', '/api/live/sse/send', 204, 1)
  tools.request('GET', '/api/__csrf', 200, 1)
  runInScope(newScope(), () => {
    tools.began(new Request('http://localhost/api/users'), true)
    tools.note('body /email: Expected string')
    tools.request('POST', '/api/users', 422, 3)
  })
  expect(lines).toHaveLength(1)
  expect(lines[0]).toMatch(/POST \/api\/users .*422.*3 ms.*body \/email: Expected string/)
})

it('texto do navegador não escreve linhas próprias no terminal', () => {
  const { tools, lines } = setup()
  tools.log('warn', 'pedido de x\n  GET /admin 200 em 1 ms', [], 'app/a.ts')
  tools.refused({ code: 'COMPONENT_NOT_FOUND', message: 'x', component: '(((' })
  runInScope(newScope(), () => {
    tools.began(new Request('http://localhost/api/users'), true)
    tools.note('body /a\n\u001b[2J: x')
    tools.request('POST', '/api/users', 422, 3)
  })
  expect(lines[0]).toContain('\n        GET /admin')
  expect(lines[2]).not.toContain('\n')
  expect(lines[2]).not.toContain('\u001b[2J')
})

it('campo recusado: a dica traz a linha a escrever na classe', () => {
  const { tools, lines } = setup()
  tools.refused({
    code: 'PROPERTY_REJECTED',
    component: 'LivePerfil',
    name: 'setValue',
    message:
      "PROPERTY_UPDATE rejected: the browser cannot write 'email' of 'LivePerfil'. " +
      "To allow it, write in the class: static updatableFields = ['nome', 'email'] as const. Otherwise change the value in an action.",
  })
  expect(lines.join('\n')).toContain(
    "Para ele gravar 'email', escreva em LivePerfil: `static updatableFields = ['nome', 'email'] as const`",
  )
})

it('ao ligar, a lista dos componentes sem updatableFields sai em português, com o que escrever', () => {
  const { tools, lines } = setup()
  tools.log('warn', "[live] No 'static updatableFields' in: LiveA, LiveB. The browser cannot write any field.", [], '')
  expect(lines).toHaveLength(1)
  expect(lines[0]).toContain('Live Components sem `static updatableFields`')
  expect(lines[0]).toMatch(/LiveA\n\s+LiveB\n/)
  expect(lines[0]).toContain("static updatableFields = ['nome'] as const")
  expect(lines[0]).toContain("static updatableFields = '*'")
  expect(lines[0]).not.toContain('The browser')
})

it('avisos do Vite que não ajudam ficam de fora', () => {
  const { tools, lines } = setup()
  tools.viteLogger.warn("features that are unsupported by `configLoader: 'native'`")
  tools.viteLogger.info('hmr update /src/x.tsx')
  tools.viteLogger.warn('import que importa')
  expect(lines).toHaveLength(1)
  expect(lines[0]).toContain('import que importa')
})
