import { Elysia, status, t } from 'elysia'
import { usersRoutes } from './users.routes'
import { roomRoutes } from './room.routes'
import { authRoutes } from './auth.routes'
import { monitoringRoutes } from './monitoring.routes'
import { pluginClientHooks } from '@core/server/plugin-client-hooks'
import { ready } from '@server/ready'
import { FLUXSTACK_VERSION } from '@core/utils/version'
import { appConfig } from '@config'

const ChecksSchema = t.Record(t.String(), t.Union([t.Literal('ok'), t.Literal('failed')]), {
  description: 'Resultado de cada conferência',
})

export const apiRoutes = new Elysia({ prefix: '/api' })
  .get('/', () => ({ name: appConfig.name, message: 'API no ar', docs: '/swagger' }), {
    response: t.Object({ name: t.String(), message: t.String(), docs: t.String() }),
    detail: {
      tags: ['Health'],
      summary: 'Início da API',
      description: 'Nome do app e onde está a documentação.',
    },
  })
  .get(
    '/health',
    () => {
      const checks = {
        status: 'ok' as 'ok' | 'degraded' | 'error',
        timestamp: new Date().toISOString(),
        uptime: process.uptime(),
        memory: {
          used: Math.round(process.memoryUsage().heapUsed / 1024 / 1024),
          total: Math.round(process.memoryUsage().heapTotal / 1024 / 1024),
        },
        version: FLUXSTACK_VERSION,
      }
      return checks
    },
    {
      response: t.Object({
        status: t.String({ description: '`ok`' }),
        timestamp: t.String({ description: 'Hora do servidor, em ISO 8601' }),
        uptime: t.Number({ description: 'Segundos desde que o servidor iniciou' }),
        memory: t.Object({
          used: t.Number({ description: 'MB em uso' }),
          total: t.Number({ description: 'MB reservados' }),
        }),
        version: t.String({ description: 'Versão do FluxStack' }),
      }),
      detail: {
        tags: ['Health'],
        summary: 'Saúde do servidor',
        description:
          'O processo está vivo: responde 200 sem conferir mais nada. Para saber se ele consegue atender, `/api/ready`.',
      },
    },
  )
  .get(
    '/ready',
    async () => {
      const { ready: isReady, checks } = await ready.report()
      return isReady
        ? { status: 'ready' as const, checks }
        : status(503, { success: false, error: 'NotReady' as const, checks })
    },
    {
      response: {
        200: t.Object({ status: t.Literal('ready'), checks: ChecksSchema }, { description: 'Pode receber visitas' }),
        503: t.Object(
          { success: t.Literal(false), error: t.Literal('NotReady'), checks: ChecksSchema },
          { description: 'Uma conferência falhou, ou o servidor está desligando' },
        ),
      },
      detail: {
        tags: ['Health'],
        summary: 'Pronto para receber visitas',
        description:
          'Para a plataforma decidir se manda visitas a este servidor: roda o que foi registrado com `ready.check()`. O motivo de uma falha fica no log.',
      },
    },
  )
  // Plugin client hooks endpoint
  .get('/__plugins/client-hooks', () => pluginClientHooks.getSignedResponse(), {
    response: t.Object({
      hooks: t.Record(t.String(), t.Array(t.String()), { description: 'Códigos por ponto de execução' }),
      signature: t.String({ description: 'Hash de `hooks`, para conferir a integridade' }),
    }),
    detail: {
      tags: ['Plugins'],
      summary: 'Códigos dos plugins para o navegador',
      description:
        'JavaScript que os plugins do servidor registram para rodar na página, como o que envia o token CSRF.',
    },
  })
  // Register routes
  .use(authRoutes)
  .use(usersRoutes)
  .use(roomRoutes)
  .use(monitoringRoutes)
