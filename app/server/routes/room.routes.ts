// Falar com as salas dos Live Components a partir de outro sistema (webhook, bot).

import { Elysia, t } from 'elysia'
import { canUseLiveApi, getLiveServer } from '@core/server/live'

const RoomParams = t.Object({
  roomId: t.String({ description: 'Id da sala: `tipo:nome` nas salas tipadas', examples: ['chat:geral'] }),
})

const notified = t.Number({ description: 'Quantos ouvintes receberam; 0 se a sala não existe' })

const ErrorSchema = (description: string) => t.Object({ success: t.Literal(false), error: t.String() }, { description })
const errors = {
  403: ErrorSchema('Token ausente ou errado; em produção é preciso definir `LIVE_API_TOKEN`'),
  503: ErrorSchema('Os Live Components ainda não iniciaram'),
}

const security = [{ bearer: [] }]

export const roomRoutes = new Elysia({ prefix: '/rooms', tags: ['Rooms'] })
  .onBeforeHandle(({ headers, status }) => {
    if (!canUseLiveApi(headers.authorization)) {
      return status(403, { success: false, error: 'Envie Authorization: Bearer <LIVE_API_TOKEN>' })
    }
    if (!getLiveServer()) return status(503, { success: false, error: 'Live Components indisponíveis' })
    return undefined
  })

  .post(
    '/:roomId/messages',
    ({ params: { roomId }, body }) => {
      const message = {
        id: `api-${crypto.randomUUID()}`,
        user: body.user || 'API Bot',
        text: body.text,
        timestamp: Date.now(),
      }
      const notified = getLiveServer()!.roomManager.emitToRoom(roomId, 'message:new', message)
      return { success: true as const, message, notified, roomId }
    },
    {
      params: RoomParams,
      body: t.Object({
        user: t.Optional(t.String({ description: 'Quem assina; sem ele, "API Bot"', maxLength: 50 })),
        text: t.String({
          description: 'Texto da mensagem',
          minLength: 1,
          maxLength: 1000,
          examples: ['Deploy concluído'],
        }),
      }),
      response: {
        200: t.Object({
          success: t.Literal(true),
          message: t.Object({ id: t.String(), user: t.String(), text: t.String(), timestamp: t.Number() }),
          notified,
          roomId: t.String(),
        }),
        ...errors,
      },
      detail: {
        security,
        summary: 'Enviar mensagem para a sala',
        description:
          'Emite o evento `message:new` com a mensagem pronta (id e horário). Quem está na sala recebe se ouvir esse evento; para outro nome de evento, use `/emit`.',
      },
    },
  )

  .post(
    '/:roomId/emit',
    ({ params: { roomId }, body: { event, data } }) => ({
      success: true as const,
      event,
      notified: getLiveServer()!.roomManager.emitToRoom(roomId, event, data),
      roomId,
    }),
    {
      params: RoomParams,
      body: t.Object({
        event: t.String({ description: 'Nome do evento que a sala ouve', minLength: 1, examples: ['chat:message'] }),
        data: t.Optional(t.Unknown({ description: 'Conteúdo do evento, em qualquer formato' })),
      }),
      response: {
        200: t.Object({ success: t.Literal(true), event: t.String(), notified, roomId: t.String() }),
        ...errors,
      },
      detail: {
        security,
        summary: 'Emitir evento na sala',
        description:
          'Emite qualquer evento para quem está na sala, como se um componente do servidor chamasse `emit()`. O formato de `data` não é conferido.',
      },
    },
  )

  .get(
    '/stats',
    () => ({
      success: true as const,
      rooms: getLiveServer()!.roomManager.getStats(),
      events: getLiveServer()!.roomEvents.getStats(),
    }),
    {
      response: {
        200: t.Object({
          success: t.Literal(true),
          rooms: t.Unknown({ description: 'Total de salas e, por sala, os membros' }),
          events: t.Unknown({ description: 'Ouvintes registrados por evento' }),
        }),
        ...errors,
      },
      detail: {
        security,
        summary: 'Estatísticas das salas',
        description: 'Salas ativas, quantos membros cada uma tem e quais eventos têm ouvintes.',
      },
    },
  )
