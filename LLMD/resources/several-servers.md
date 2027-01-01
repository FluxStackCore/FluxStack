# Vários servidores

Um servidor basta para a maioria dos sites, e é mais simples de cuidar. Use mais de um quando ele não der conta, ou quando o
site não puder parar se uma máquina parar. **O tempo real entre servidores é experimental.**

## Antes do tempo real

| O quê | O que fazer |
| --- | --- |
| Contas, sessões e tarefas | [Postgres](./database.md) (`--db postgres`). Na memória ou no SQLite, cada servidor teria as suas |
| Segredos | `LIVE_STATE_SECRET` e `RSC_ACTIONS_KEY` iguais em todos. `RSC_ACTIONS_KEY` também no build |
| Páginas guardadas | Um driver de cache que os servidores dividam: [Várias instâncias](./page-cache.md#várias-instâncias) |
| Arquivos recebidos | A pasta `uploads/` num disco que todos leiam |
| Balanceador | Manda cada visitante sempre ao mesmo servidor (*sticky session*, por cookie ou por IP) |

O balanceador precisa disso porque os Live Components usam SSE e HTTP por padrão: a tela recebe por um pedido e manda por
outros, e todos têm de chegar ao servidor em que ela está. Se ele cair, a tela se liga a outro e continua do estado em que estava.
Só com `VITE_LIVE_TRANSPORT=websocket` a conexão é uma só, e qualquer balanceador serve.

## Live Components

```bash
bun add ioredis
```

Em `config/redis.config.ts`:

```ts
import { config, defineConfig } from '@core/config/define'

export const redisConfig = defineConfig({
  url: config.string('REDIS_URL', 'redis://localhost:6379'),
})
```

Em `app/server/index.ts`, troque `.use(liveComponentsPlugin)`:

```ts
import { RedisClusterAdapter, RedisRoomAdapter } from '@fluxstack/live/redis'
import Redis from 'ioredis'
import { redisConfig } from '@config/redis.config'

const redis = new Redis(redisConfig.url)

// ...
  .use(
    liveComponentsPlugin.with({
      cluster: new RedisClusterAdapter({ redis }),
      roomPubSub: new RedisRoomAdapter({ redis }),
      relayRoomEvents: true,
      shareRoomState: true,
    }),
  )
```

Ligue em todos os servidores. Cada linha é uma coisa:

| Opção | O que passa a valer em todos |
| --- | --- |
| `cluster` | Componente `static singleton = true`: uma instância para todos os servidores. Se o dono cai, outro assume com o último estado |
| `roomPubSub` | Quem está na sala (`static presence`) |
| `relayRoomEvents` | `emit()` numa sala chega a quem está nos outros |
| `shareRoomState` | O estado da sala, `meta`, `memberCount` e `maxMembers` |

`relayRoomEvents` e `shareRoomState` precisam de `roomPubSub`: sem ele, o servidor não liga e diz por quê.

## O que muda no seu código

- **Espere o `join()` antes de ler `room.state`.** Com um servidor a sala está na memória; com vários, ela vem do Redis.
- **Some dentro do banco, e não na sala, o que não pode errar.** Dois servidores que fazem `setState({ n: n + 1 })` ao mesmo
  tempo podem contar um só: no mesmo campo, vale o último. Campos diferentes e itens novos numa lista ficam todos.
- **Dê a cada item de lista um `id` único em todos**, como `crypto.randomUUID()`.
- **`onCreate` roda em cada servidor.** Um relógio ligado ali bate uma vez por servidor.

## O que não cruza

- O estado de um componente comum, que é de uma tela só.
- As salas de um singleton: o que elas mandam chega às pessoas do servidor em que ele mora. As dos outros recebem o estado dele.
- [`onRevalidate`](./page-cache.md#ouvir-a-invalidação-no-servidor-onrevalidate): só ouve quem está no servidor que chamou `revalidateTag`.
- A ordem entre servidores: duas pessoas que escrevem no mesmo instante podem ver as mensagens trocadas.

Os detalhes, e o que acontece quando o Redis cai: [`@fluxstack/live/redis`](https://github.com/FluxStackCore/fluxstack-live/tree/main/packages/redis#readme).
