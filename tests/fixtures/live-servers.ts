// Um dos servidores ligados ao mesmo Redis em tests/integration/live/several-servers.test.ts, com a configuração do guia
// LLMD/resources/several-servers.md.
import Redis from 'ioredis'
import { LiveComponent } from '@fluxstack/live'
import { RedisClusterAdapter, RedisRoomAdapter } from '@fluxstack/live/redis'
import { FluxStackFramework } from '@core/server'
import { getLiveServer, liveComponentsPlugin } from '@core/server/live'

class Board extends LiveComponent<typeof Board.defaultState> {
  static componentName = 'Board'
  static singleton = true
  static publicActions = ['add'] as const
  static updatableFields = [] as const
  static defaultState = { n: 0 }
  add() {
    this.state.n++
  }
}

const redis = new Redis(process.env.REDIS_URL ?? '')
const prefix = process.env.PREFIXO ?? ''

const framework = new FluxStackFramework()
framework.use(
  liveComponentsPlugin.with({
    cluster: new RedisClusterAdapter({ redis, prefix: `${prefix}cluster:` }),
    roomPubSub: new RedisRoomAdapter({ redis, prefix: `${prefix}rooms:` }),
    relayRoomEvents: true,
    shareRoomState: true,
  }),
)
await framework.listen()
getLiveServer()?.registry.registerComponentClass('Board', Board)
console.log('PRONTO')
