// Dois servidores do framework, em processos separados, com o mesmo Redis: o que o guia
// LLMD/resources/several-servers.md promete para os Live Components.
import { spawn, type ChildProcess } from 'child_process'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { LiveComponentHandle, LiveConnection } from '@fluxstack/live/client'
import { LiveRoomChat } from '@server/live/LiveRoomChat'
import { LiveSharedCounter } from '@server/live/LiveSharedCounter'
import type { ChatRoom } from '@server/live/rooms/ChatRoom'
import { freePort } from '../../fixtures/free-port'
import { hasRedis, REDIS_URL } from '../../fixtures/redis'

const running: ChildProcess[] = []
const connections: LiveConnection[] = []
afterEach(async () => {
  for (const connection of connections.splice(0)) connection.destroy()
  await Promise.all(
    running.splice(0).map(
      (server) =>
        new Promise<void>((resolve) => {
          if (server.exitCode !== null || server.signalCode !== null) return resolve()
          server.once('exit', () => resolve())
          server.kill('SIGKILL')
        }),
    ),
  )
})

async function start(prefix: string) {
  const port = await freePort()
  const server = spawn('bun', ['tests/fixtures/live-servers.ts'], {
    env: {
      ...process.env,
      NODE_ENV: 'development',
      PORT: String(port),
      HOST: '127.0.0.1',
      SHOW_SERVER_BANNER: 'false',
      REDIS_URL,
      PREFIXO: prefix,
      LIVE_STATE_SECRET: 'o-mesmo-segredo-nos-dois-servidores',
    },
  })
  running.push(server)
  let output = ''
  await new Promise<void>((resolve, reject) => {
    const listen = (chunk: Buffer) => {
      output += chunk
      if (output.includes('PRONTO')) resolve()
    }
    server.stdout.on('data', listen)
    server.stderr.on('data', listen)
    server.once('exit', (code) => reject(new Error(`saiu com ${code}: ${output}`)))
  })
  /** Uma pessoa ligada a este servidor, com um componente montado. */
  const open = async <T extends object>(component: string, initialState: Partial<T>) => {
    const connection = new LiveConnection({ url: `ws://127.0.0.1:${port}/api/live/ws`, transport: 'websocket' })
    connections.push(connection)
    const handle = new LiveComponentHandle<T>(connection, component, { initialState })
    await vi.waitFor(() => expect(handle.mounted, handle.error ?? '').toBe(true), 10_000)
    return handle
  }
  return { server, open }
}

describe.skipIf(!hasRedis)('dois servidores', () => {
  const both = async () => {
    const prefix = `fluxstack-teste-${Date.now()}-${Math.random()}:`
    return Promise.all([start(prefix), start(prefix)])
  }
  const chat = { ...LiveRoomChat.defaultState }
  const counter = { ...LiveSharedCounter.defaultState }

  it('a mensagem chega a quem está no outro, com quem está na sala; quem chega depois vê a conversa', async () => {
    const [a, b] = await both()
    const [ana, bia] = [
      await a.open('LiveRoomChat', { ...chat, username: 'Ana' }),
      await b.open('LiveRoomChat', { ...chat, username: 'Bia' }),
    ]
    for (const person of [ana, bia]) await person.call('joinRoom', { roomId: 'geral', roomName: 'Geral' })
    const said = (person: typeof ana) => (person.state.messages.geral ?? []).map(({ text }) => text)
    await ana.call('sendMessage', { text: 'oi daqui' })
    // Ao mesmo tempo, em servidores diferentes, cada tela poderia ver as duas numa ordem.
    await vi.waitFor(() => expect(said(bia)).toEqual(['oi daqui']), 10_000)
    await bia.call('sendMessage', { text: 'oi de cá' })
    await vi.waitFor(() => {
      expect(said(ana)).toEqual(['oi daqui', 'oi de cá'])
      expect(said(bia)).toEqual(['oi daqui', 'oi de cá'])
    }, 10_000)
    const caio = await b.open('LiveRoomChat', { ...chat, username: 'Caio' })
    await caio.call('joinRoom', { roomId: 'geral', roomName: 'Geral' })
    expect(said(caio)).toEqual(['oi daqui', 'oi de cá'])
    await vi.waitFor(() => {
      const people = ana.room<ChatRoom>('chat:geral').presence.map(({ name }) => name)
      expect([...people].sort()).toEqual(['Ana', 'Bia', 'Caio'])
    }, 10_000)
    // O primeiro liga os dois servidores do zero, com a suíte inteira rodando junto. Cada espera acima tem o seu limite.
  }, 60_000)

  it('o contador de sala é um só, também para quem chega depois', async () => {
    const [a, b] = await both()
    const ana = await a.open('LiveSharedCounter', { ...counter, username: 'Ana' })
    await ana.call('increment')
    await ana.call('increment')
    const bia = await b.open('LiveSharedCounter', { ...counter, username: 'Bia' })
    await vi.waitFor(() => expect(bia.state.count).toBe(2), 10_000)
    await bia.call('increment')
    await vi.waitFor(() => expect([ana.state.count, bia.state.count]).toEqual([3, 3]), 10_000)
  })

  it('um singleton é um só, e o outro servidor assume quando o dono sai', async () => {
    const [a, b] = await both()
    const ana = await a.open('Board', { n: 0 })
    const bia = await b.open('Board', { n: 0 })
    await ana.call('add')
    await bia.call('add')
    await vi.waitFor(() => expect([ana.state.n, bia.state.n]).toEqual([2, 2]), 10_000)
    a.server.kill('SIGKILL')
    // O servidor morto perde a posse quando ela vence (30 s).
    await vi.waitFor(
      async () => {
        await bia.call('add').catch(() => {})
        expect(bia.state.n).toBeGreaterThan(2)
      },
      { timeout: 45_000, interval: 1000 },
    )
  }, 70_000)
})

it('pedir salas divididas sem dizer por onde é um erro ao ligar, e não um aviso perdido', async () => {
  const { liveComponentsPlugin } = await import('@core/server/live')
  const plugin = liveComponentsPlugin.with({ relayRoomEvents: true })
  await expect(Promise.resolve().then(() => plugin.setup?.({} as never))).rejects.toThrow('precisam de roomPubSub')
})
