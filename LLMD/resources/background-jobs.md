# Trabalho em segundo plano

Dois jeitos, os dois de `@server/background`:

|                          | `after(fn)`                          | `defineJob({ ... })`                                      |
| ------------------------ | ------------------------------------ | --------------------------------------------------------- |
| Quando roda              | logo depois de a resposta sair       | assim que houver vaga, na hora marcada ou por cron        |
| Se der erro              | vai para o log e o `onError`         | tenta de novo, com espera crescente                       |
| Se o servidor cair       | perde                                | volta (com SQLite ou Postgres)                            |
| Bom para                 | registrar acesso, aquecer um cache   | e-mail, cobrança, webhook, relatório, limpeza noturna     |

Tudo roda no próprio servidor, sem Redis nem outro processo.

## `after`: depois da resposta

```ts
import { after } from '@server/background'

.post('/pedidos', async ({ body }) => {
  const pedido = await criarPedido(body)
  after(() => registrarAcesso(pedido.id)) // a pessoa não espera por isto
  return pedido
})
```

- Funciona em rota, Server Action, página e action de Live Component; fora deles roda em seguida.
- Numa Server Action ou numa página com `cache = false`, espera a página terminar de ser enviada. Numa rota sua que envia aos
  poucos (stream), roda quando o envio começa.
- Numa página em cache roda quando a página é montada, não a cada visita (e também no `bun run build`).
- Dentro dele `actionRequest()` e `pageRequest()` ainda leem os dados do pedido, mas não dá mais para gravar cookies.
- O desligamento espera, até `SHUTDOWN_TIMEOUT_MS`.

## Tarefas

Uma por arquivo em `app/server/jobs/`, exportada no `index.ts` da pasta:

```ts
// app/server/jobs/boas-vindas.ts
import { defineJob } from '@server/background'

export const boasVindas = defineJob({
  name: 'boas-vindas',
  run: async ({ userId }: { userId: number }, { signal }) => {
    const resposta = await fetch('https://email.exemplo/enviar', { method: 'POST', body: JSON.stringify({ userId }), signal })
    if (!resposta.ok) throw new Error(`E-mail recusado: ${resposta.status}`) // sem isto, um 500 conta como sucesso
  },
})

// app/server/jobs/index.ts
export { boasVindas } from './boas-vindas'
```

```ts
import { boasVindas } from '@server/jobs'

await boasVindas.enqueue({ userId: 7 })
await boasVindas.enqueue({ userId: 7 }, { delay: 3600 }) // daqui a uma hora
await boasVindas.enqueue({ userId: 7 }, { at: new Date('2027-01-01T09:00:00') })
```

Só o que está no `index.ts` é retomado ao ligar: uma tarefa importada só por uma página fica parada até alguém abrir essa página.

| Opção      | Padrão | O que faz                                                                                       |
| ---------- | ------ | ----------------------------------------------------------------------------------------------- |
| `name`     |        | Único. Fica guardado na fila: se mudar, o que estava nela não roda mais                         |
| `attempts` | 5      | Vezes que tenta. Espera 10 s, 40 s, 2 min 40 s, 10 min 40 s... até 1 h (`JOBS_RETRY_SECONDS`)   |
| `every`    |        | Repete sozinha: cron de cinco campos, na hora do servidor (`TZ`). `'0 3 * * *'` é todo dia às 3h |
| `single`   | false  | Uma execução de cada vez; as outras esperam                                                     |
| `timeout`  | 600    | Segundos até ser dada como presa: conta como falha e o `signal` avisa. Até 2147483 (24 dias)    |

```ts
export const limpeza = defineJob({ name: 'limpeza', every: '0 3 * * *', single: true, run: () => apagarAntigos() })
```

**Horário de verão:** com a hora marcada (`30 2 * * *`), roda uma vez por dia. No dia em que essa hora não existe, roda uma hora
depois; no dia em que ela se repete, só na primeira. Com `*` na hora (`0 * * * *`, `0 */2 * * *`), segue o tempo corrido.

Se o servidor estava desligado na hora marcada, ela roda uma vez ao ligar (com SQLite ou Postgres).

**Repetir não pode fazer mal.** Se o servidor cai depois de mandar o e-mail e antes de anotar que terminou, a tarefa roda de novo.
Guarde o que já foi feito, ou use a chave de idempotência do serviço.

**Mande ids, não os dados.** O conteúdo vira JSON e fica no banco até a tarefa terminar; não ponha senhas nem tokens.

### Onde a fila fica

- **SQLite** (`create-fluxstack --db sqlite`): já vem ligado, na tabela `jobs` de `data/app.sqlite`. `enqueue` dentro de
  `db().transaction()` entra ou é desfeita junto com os seus dados: chame-o sem `await`.
- **Postgres** (`create-fluxstack --db postgres`): já vem ligado, na tabela `jobs`. Vários servidores dividem a fila, e cada
  tarefa é entregue a um só; `single` e `every` valem entre todos. `enqueue` **não** entra no seu `sql.begin`: chame-o depois que
  a transação terminar. Com o banco fora do ar a fila espera, e volta a andar sozinha em até 5 s depois que ele volta.
- **Memória** (sem banco): funciona igual, mas **o que estiver na fila se perde quando o servidor reinicia**. O servidor avisa no log, na primeira tarefa.
- **Outro banco:** implemente `JobStore` (`@core/server/jobs/store.ts`; parta de `app/server/db/jobs.ts`) e, em
  `app/server/background.ts`, `jobs.use(new MinhaFila())`.

Num projeto que já tem `app/server/db/`, traga `jobs.ts`, crie a tabela `jobs` numa migração (copie-a de `migrations/0001_contas_sessoes_tarefas.sql`) e ponha
`jobs.use(new SqliteJobStore())` em `app/server/background.ts`.

**Num script ou comando** (`bun scripts/importar.ts`), a tarefa entra na mesma fila, e o servidor a pega em até um minuto. Para isso a fila é ligada em
`app/server/background.ts`, que todo `defineJob` importa. Num projeto criado antes da 1.29 ela está em `app/server/index.ts`: mude a linha de lugar. Com a
fila na memória, a tarefa some com o script: ele termina com erro e diz quantas se perderam.

### Queda, desligamento e limite

- Cada tarefa é entregue por 30 s, renovados enquanto ela roda. Se o servidor cai, ela volta para a fila em até 30 s. Quem derruba o
  servidor em todas as tentativas vai para a lista das que falharam.
- No desligamento nenhuma tarefa nova começa e as que estão rodando têm até 1,5 s antes de `SHUTDOWN_TIMEOUT_MS`. Passado isso, o
  `signal` avisa e a tarefa volta para a fila, sem contar a tentativa.
- Rodam até 5 ao mesmo tempo (`JOBS_CONCURRENCY`), no mesmo processo do site: conta pesada trava as páginas. Para isso, abra um `Worker`.
- Parado, o servidor olha o banco uma vez por minuto. Com vários servidores, quem põe a tarefa na fila a pega na hora; se ele
  estiver cheio, os outros a pegam nessa olhada.

### Ver as que falharam

`GET /api/jobs` mostra quantas esperam, rodam e falharam, com o motivo; `POST /api/jobs/:id/retry` manda uma de novo. Em
produção exigem `MONITORING_TOKEN`. Ficam guardadas as 1000 falhas mais recentes. O erro final também vai para o
[`onError`](./monitoring.md#erros-num-serviço).

### Testar

```ts
import { jobs } from '@core/server/jobs'

jobs.start()
await boasVindas.enqueue({ userId: 7 })
await jobs.stop(5000) // não começa outras; espere antes o efeito que você quer conferir
```
