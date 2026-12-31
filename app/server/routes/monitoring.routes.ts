// Acompanhar o site em produção: métricas e tarefas que falharam.

import { Elysia, t } from 'elysia'
import { monitoringConfig } from '@config'
import { hasServiceToken } from '@core/server/http/service-token'
import { jobs } from '@core/server/jobs'
import { metricsText } from '@core/server/monitoring'

const ErrorSchema = (description: string) => t.Object({ success: t.Literal(false), error: t.String() }, { description })
const denied = {
  403: ErrorSchema('Token ausente ou errado; em produção é preciso definir `MONITORING_TOKEN`'),
}
const security = [{ bearer: [] }]

export const monitoringRoutes = new Elysia({ tags: ['Monitoring'] })
  .onBeforeHandle(({ headers, status }) => {
    if (hasServiceToken(headers.authorization, monitoringConfig.token)) return undefined
    return status(403, { success: false, error: 'Envie Authorization: Bearer <MONITORING_TOKEN>' })
  })

  .get(
    '/metrics',
    ({ set }) => {
      set.headers['content-type'] = 'text/plain; version=0.0.4; charset=utf-8'
      return metricsText()
    },
    {
      response: { 200: t.String({ description: 'Contadores e tempos no formato do Prometheus' }), ...denied },
      detail: {
        security,
        summary: 'Métricas',
        description:
          'Pedidos e tempos por rota, página, action de Live Component e tarefa, mais erros e memória. Zeram quando o servidor reinicia.',
      },
    },
  )

  .get('/jobs', async () => ({ success: true as const, ...(await jobs.counts()), failures: await jobs.failed() }), {
    response: {
      200: t.Object({
        success: t.Literal(true),
        waiting: t.Number({ description: 'Na fila, inclusive as agendadas' }),
        running: t.Number({ description: 'Rodando agora' }),
        failed: t.Number({ description: 'Esgotaram as tentativas' }),
        failures: t.Array(
          t.Object({
            id: t.Number(),
            name: t.String(),
            attempts: t.Number(),
            error: t.String({ description: 'Mensagem do último erro' }),
            failedAt: t.Number({ description: 'Hora, em ms' }),
          }),
          { description: 'As 100 falhas mais recentes. O conteúdo da tarefa não aparece: pode ter dado pessoal' },
        ),
      }),
      ...denied,
    },
    detail: {
      security,
      summary: 'Tarefas em segundo plano',
      description: 'Quantas esperam, rodam e falharam, com o motivo das falhas.',
    },
  })

  .post(
    '/jobs/:id/retry',
    async ({ params, status }) =>
      (await jobs.retry(params.id))
        ? { success: true as const }
        : status(404, { success: false, error: 'Essa tarefa não está entre as que falharam' }),
    {
      params: t.Object({ id: t.Numeric({ description: 'Id da falha, de `GET /api/jobs`' }) }),
      response: {
        200: t.Object({ success: t.Literal(true) }),
        404: ErrorSchema('Não há falha com esse id'),
        ...denied,
      },
      detail: {
        security,
        summary: 'Tentar de novo uma tarefa que falhou',
        description: 'Ela volta para a fila com todas as tentativas.',
      },
    },
  )
