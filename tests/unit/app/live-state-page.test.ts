// `liveState()` de `@server/page`: o primeiro HTML de uma página traz o estado atual de um
// Live Component singleton, e a página fica no cache por no máximo 1 segundo.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LiveComponent } from '@fluxstack/live'
import { testLive, type TestLive } from '@fluxstack/live/client/testing'
import { MemoryPageStore, type RscCacheStore } from '@core/plugins/built-in/rsc/cache'
import { pageCacheRegistry as registry } from '@core/plugins/built-in/rsc/revalidate'
import { servePage } from '@core/plugins/built-in/rsc/serve'
import { setLiveServer } from '@core/server/live/live-server'
import type { LiveServer } from '@fluxstack/live'
import { liveState } from '@server/page'

class LivePoll extends LiveComponent<{ coffee: number; tea: number }, { voters: string[] }> {
  static componentName = 'LivePoll'
  static singleton = true
  static defaultState = { coffee: 0, tea: 0 }
  static publicActions = ['voteCoffee'] as const
  voteCoffee() {
    this.$private.voters = [...(this.$private.voters ?? []), 'alguém']
    this.state.coffee++
  }
}
class Notes extends LiveComponent<{ text: string }> {
  static componentName = 'Notes'
  static defaultState = { text: '' }
}
class StaffBoard extends LivePoll {
  static componentName = 'StaffBoard'
  static auth = { required: true }
}

let live: TestLive
let store: RscCacheStore
let renders: number

/** Uma visita a `/poll`, cuja página mostra o que `liveState` devolveu. */
const visit = (component: Parameters<typeof liveState>[0] = LivePoll) =>
  servePage(
    // Com o cookie de CSRF já emitido: sem ele a primeira resposta leva Set-Cookie e sai como privada.
    new Request('http://localhost/poll', { headers: { cookie: 'XSRF-TOKEN=x' } }),
    async () => {
      renders++
      const state = await liveState(component)
      return new Response(`<p>${JSON.stringify(state)}</p>`, { headers: { 'Content-Type': 'text/html' } })
    },
    {
      store,
      registry,
      cacheEnabled: true,
      ttl: 60,
      swr: 60,
      browserMaxAge: 0,
      maxEntryBytes: 1_000_000,
      sessionCookie: 'fluxstack_session',
    },
  )

beforeEach(async () => {
  renders = 0
  store = new MemoryPageStore()
  registry.configure({ store: () => store })
  live = await testLive({ components: [LivePoll, Notes, StaffBoard] })
  setLiveServer(live.server)
})
afterEach(async () => {
  vi.useRealTimers()
  registry.configure(null)
  setLiveServer(null as unknown as LiveServer)
  await live.close()
})

describe('liveState', () => {
  it('com alguém conectado, o HTML traz o estado de agora, sem $private', async () => {
    const poll = await (await live.connect()).mount(LivePoll)
    for (let i = 0; i < 3; i++) await poll.call('voteCoffee')
    expect(await (await visit()).text()).toBe('<p>{"coffee":3,"tea":0}</p>')
  })

  it('a página vale 1 segundo, no servidor e no CDN, e o cache continua valendo', async () => {
    const poll = await (await live.connect()).mount(LivePoll)
    await poll.call('voteCoffee')

    const responses = await Promise.all(Array.from({ length: 30 }, () => visit()))
    expect(renders).toBe(1)
    for (const response of responses) {
      expect(response.headers.get('cache-control')).toBe('public, s-maxage=1, stale-while-revalidate=1')
    }

    // Mudou dentro do mesmo segundo: a cópia guardada ainda serve. Passado o prazo, monta de novo.
    await poll.call('voteCoffee')
    expect(await (await visit()).text()).toContain('"coffee":1')
    await new Promise((resolve) => setTimeout(resolve, 1100))
    expect(await (await visit()).text()).toContain('"coffee":2')
    expect(renders).toBe(2)
  })

  it('sem ninguém conectado o singleton não existe: sai o defaultState', async () => {
    const ana = await live.connect()
    const poll = await ana.mount(LivePoll)
    await poll.call('voteCoffee')
    ana.close()
    await live.settle()
    expect(await liveState(LivePoll)).toEqual({ coffee: 0, tea: 0 })
  })

  it('sem servidor Live (o build): sai o defaultState', async () => {
    setLiveServer(null as unknown as LiveServer)
    expect(await liveState(LivePoll)).toEqual({ coffee: 0, tea: 0 })
  })

  it('recusa componente que não é singleton e componente que pede login', async () => {
    await expect(liveState(Notes)).rejects.toThrow(/not a singleton/)
    await expect(liveState(StaffBoard)).rejects.toThrow(/requires login/)
  })
})
