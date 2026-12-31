# Acompanhar o site em produção

Já vem ligado: id em cada pedido, métricas, aviso do que está lento e um lugar só para os erros. Falta abrir a porta para o seu
Prometheus e, se quiser, ligar um serviço de erros.

## Pronto para receber visitas

| Endereço      | Responde                                                      | Quem pergunta                                             |
| ------------- | ------------------------------------------------------------- | --------------------------------------------------------- |
| `/api/health` | 200 sempre: o processo está vivo                              | um monitor de fora; quem reinicia processo travado        |
| `/api/ready`  | 200 ou 503: ele consegue atender. 503 também ao desligar      | a plataforma, antes de mandar visitas à versão nova       |

`/api/ready` roda o que você registrar em `app/server/index.ts`. Com `--db sqlite`, o banco já vem registrado:

```ts
import { ready } from '@server/ready'

ready.check('banco', () => db().query('SELECT 1').get())
ready.check('estoque', () => estoque.ping(), { timeout: 1000 }) // padrão: 2000 ms
```

Falha se a função lançar, rejeitar ou passar do prazo. A resposta traz só o nome e `ok` ou `failed`, porque a rota é pública; o
motivo vai para o log, uma vez ao cair e outra ao voltar.

**Registre só o indispensável.** Com um servidor só, uma conferência que falha tira o site inteiro do ar. Serviço de e-mail,
pagamento ou qualquer coisa sem a qual o site ainda mostra as páginas fica de fora.

## Id do pedido

Cada pedido recebe um id curto (`3f9a1c20b7de`), que aparece:

- na resposta, no header `X-Request-Id`;
- em toda linha de log escrita durante o pedido (`#3f9a1c20b7de`), inclusive no `after()`;
- no corpo do erro 500 da API (`requestId`) e no `onError`.

Quem reclamar de um erro pode mandar o id, e você acha tudo com um `grep`. Se há um proxy seu na frente (`TRUST_PROXY`), vale o
`X-Request-Id` que ele mandar. No nginx: `proxy_set_header X-Request-Id $request_id;`, que também troca o que o visitante inventar.

## Log em JSON

`LOG_FORMAT=json` escreve uma linha por registro, para o coletor separar os campos:

```json
{"time":"2026-12-31T00:21:22.556Z","level":"info","message":"GET /api/health 200","requestId":"3f9a1c20b7de","method":"GET","path":"/api/health","status":200,"ms":2,"ip":"203.0.113.7"}
```

O log tem o caminho pedido e o IP, nunca a busca (`?token=...`), os cookies ou o corpo. O que o seu código passa ao `console.log`
sai como texto comum: use o `logger` de `@core/utils/logger`. Ele também impede que uma quebra de linha num texto do navegador
pareça outro registro: no formato de texto, o que passa da primeira linha vai recuado.

## Métricas

`GET /api/metrics`, no formato do Prometheus. Em desenvolvimento é aberta; em produção responde 403 até você definir
`MONITORING_TOKEN`:

```yaml
# prometheus.yml
scrape_configs:
  - job_name: meu-app
    metrics_path: /api/metrics
    authorization: { credentials: O_MESMO_MONITORING_TOKEN }
    static_configs: [{ targets: ['meu-app:3000'] }]
```

| Métrica                                                             | Rótulos                       |
| ------------------------------------------------------------------- | ----------------------------- |
| `fluxstack_http_requests_total`                                     | `method`, `route`, `status`   |
| `fluxstack_http_request_duration_seconds` (histograma)              | `method`, `route`             |
| `fluxstack_live_actions_total` e `..._action_duration_seconds`      | `component`, `action`, `result` |
| `fluxstack_jobs_total` e `fluxstack_job_duration_seconds`           | `job`, `result`               |
| `fluxstack_jobs_waiting`, `_running`, `_failed`                     |                               |
| `fluxstack_errors_total`                                            | `source`                      |
| `fluxstack_live_connections`, `process_*` (memória, CPU, início)    |                               |

- `route` é o padrão (`/users/:id`, `/blog/:slug`), nunca o endereço. Arquivos e endereços que não existem dividem `(other)`, então
  ninguém enche a memória inventando endereços. Uma Server Action aparece como `POST` da página dela.
- O tempo vai até a resposta começar a sair.
- Ficam na memória e zeram quando o servidor reinicia; o Prometheus lida com isso.

Exemplos: `histogram_quantile(0.95, sum by (le, route) (rate(fluxstack_http_request_duration_seconds_bucket[5m])))` é o tempo de 95%
dos pedidos por rota; `increase(fluxstack_errors_total[5m]) > 0` serve de alerta.

## O que está lento

Rota, página ou action de Live Component que passe de `SLOW_REQUEST_MS` (1000 em produção, desligado em desenvolvimento) vai para o
log, no máximo uma vez por minuto cada: `Lento: GET /relatorio/:mes levou 2310 ms`.

## Erros num serviço

Todo erro inesperado passa por `onError`, em `app/server/index.ts`:

```ts
import { onError } from '@core/server/monitoring'

onError((error, { source, name, requestId }) => {
  Sentry.captureException(error, { tags: { source, name, requestId } })
})
```

- `source` diz de onde veio: `route`, `page`, `action`, `live`, `after`, `job` (só depois da última tentativa) ou `process` (promessa sem
  `await`, exceção solta). `name` é o padrão da rota, `Componente.action` ou o nome da tarefa. `digest` é o código da tela de erro.
- O endereço, os headers e o corpo do pedido não vão junto, porque podem ter dado pessoal. A mensagem do erro vai como o seu código a
  escreveu: não ponha senha nem documento nela.
- Não contam como erro: dados inválidos (422), `throw status(...)`, não encontrado, `notFound()`, `redirect()` e `LiveError`. Numa action, use
  `throw new LiveError('SEM_ESTOQUE', 'Produto esgotado')` para o que é esperado; um `Error` comum é tratado como falha.
- Resposta enviada aos poucos (`async function*`, `ReadableStream`): um erro no meio chega aqui, e a conexão cai. Quem baixa vê a falha,
  e não um arquivo pela metade com cara de completo. Numa `Response` montada por você a conexão também cai, mas o erro não chega aqui.
- Um `onError` que falha vai para o log e não atrapalha o pedido. O desligamento espera os envios.

É diferente do `onError` de um plugin, que só vê os erros das rotas da API, inclusive 404 e dados inválidos. Nenhum dos dois troca a resposta.

## OpenTelemetry

Não vem no projeto porque são mais de 40 pacotes. Para ver as rotas da API no Jaeger, Grafana Tempo ou outro:

```bash
bun add @elysiajs/opentelemetry @opentelemetry/sdk-trace-node @opentelemetry/exporter-trace-otlp-proto
```

```ts
// app/server/index.ts, antes de framework.routes(appInstance)
import { opentelemetry } from '@elysiajs/opentelemetry'
import { BatchSpanProcessor } from '@opentelemetry/sdk-trace-node'
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-proto'

framework.getApp().use(
  opentelemetry({ serviceName: 'meu-app', spanProcessors: [new BatchSpanProcessor(new OTLPTraceExporter())] }),
)
```

O endereço do coletor vem de `OTEL_EXPORTER_OTLP_ENDPOINT` (ex.: `http://localhost:4318`). Testado no build de produção, com
`@elysiajs/opentelemetry` 1.4. As páginas não aparecem: elas respondem antes das rotas do Elysia; para elas, use as métricas.
