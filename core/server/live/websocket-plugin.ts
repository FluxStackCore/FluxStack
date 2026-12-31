// FluxStack Live Components Plugin — delegates to @fluxstack/live

import { LiveServer } from '@fluxstack/live'
import type { LiveAuthProvider, LiveRoomClass } from '@fluxstack/live'
import { ElysiaTransport } from '@fluxstack/live-elysia'
import type { Plugin, PluginContext } from '@core/plugins/types'
import { getElysiaApp } from '@core/plugins/host-app'
import { canUseLiveApi } from './http-access'
import { pluginsConfig } from '@config'
import { resolveClientIP, trustedProxyHops } from '@core/utils/client-ip'
import { generateLiveComponentsFile } from '@fluxstack/live/build'
import path from 'path'
import { writeLiveRoomsFile } from '@core/build/live-rooms-file'
import { findRoomClasses } from './room-classes'
import { setLiveServer } from './live-server'
import { observeAction } from '@core/server/monitoring'
import { logger } from '@core/utils/logger'
import { devTools } from '@core/utils/dev-tools'

/** Só neste módulo, no processo do servidor. No app, use `getLiveServer()`, que vale também em Server Actions. */
export let liveServer: LiveServer | null = null

// Queue for auth providers registered before LiveServer is created
export const pendingAuthProviders: LiveAuthProvider[] = []
// Queue for room classes registered before LiveServer is created
export const pendingRoomClasses: LiveRoomClass[] = []

/** O limite de upload de quem não entrou é por IP: atrás de proxy, o do visitante. */
const getRemoteAddress = (request: Request, socketAddress: string) =>
  resolveClientIP(request, { trustProxy: trustedProxyHops(), socketAddress })

export const liveComponentsPlugin: Plugin = {
  name: 'live-components',
  version: '2.0.0',
  description: 'Real-time Live Components powered by @fluxstack/live',
  author: 'FluxStack Team',
  priority: 'normal',
  category: 'core',
  tags: ['websocket', 'real-time', 'live-components'],

  setup: async (context: PluginContext) => {
    const isProd = process.env.NODE_ENV === 'production'
    const componentsPath = path.join(process.cwd(), 'app', 'server', 'live')

    // Em DEV: (re)gera as listas de componentes e de salas varrendo o disco.
    // Em PROD: o app/server/live não existe no dist — o registro estático já
    // foi gerado no build e bundlado. Pular a geração (evita erro de FS).
    if (!isProd) {
      generateLiveComponentsFile({
        componentsDir: componentsPath,
        outFile: path.join(__dirname, 'auto-generated-components.ts'),
        importPrefix: '@app/server/live',
      })
      writeLiveRoomsFile({
        roomsDir: path.join(componentsPath, 'rooms'),
        outFile: path.join(__dirname, 'auto-generated-rooms.ts'),
        importPrefix: '@app/server/live/rooms',
      })
    }
    const { liveComponentClasses } = await import('./auto-generated-components')
    const { liveRoomModules } = await import('./auto-generated-rooms')

    // Duas cópias físicas de elysia (FluxStack e fluxstack-live/node_modules): tipos nominalmente distintos, mesma API.
    const transport = new ElysiaTransport(getElysiaApp(context) as never)

    liveServer = new LiveServer({
      transport,
      // SÓ em dev: componentsPath dispara o auto-discover dinâmico (import() do
      // disco). Em PROD isso carrega os componentes de uma instância SEPARADA do
      // @fluxstack/live (source linkado), com _ctx null → "LiveServer.start() must
      // be called". Em prod usamos APENAS o registro estático (components), que
      // está no mesmo bundle onde start() setou o context.
      ...(isProd ? {} : { componentsPath }),
      wsPath: '/api/live/ws',
      httpPrefix: '/api/live',
      authorizeHttp: ({ headers }) => canUseLiveApi(headers.authorization),
      // Transporte SSE (fallback para redes que bloqueiam WebSocket).
      sse: pluginsConfig.liveSseEnabled ? { path: '/api/live/sse', getRemoteAddress } : false,
      // Transporte HTTP puro (long-polling): passa em qualquer rede.
      http: pluginsConfig.liveHttpEnabled ? { path: '/api/live/http', getRemoteAddress } : false,
      // Onde o staticFilesPlugin serve os arquivos recebidos
      fileUpload: { publicPath: '/api/uploads' },
      rooms: [...findRoomClasses(liveRoomModules), ...pendingRoomClasses],
      components: liveComponentClasses,
      wrapAction: observeAction,
      onRefused: (refusal) => devTools.current?.refused(refusal),
      logger,
    })

    setLiveServer(liveServer)

    // Replay any auth providers that were registered before setup()
    for (const provider of pendingAuthProviders) {
      liveServer.useAuth(provider)
    }
    pendingAuthProviders.length = 0
    pendingRoomClasses.length = 0

    await liveServer.start()
    context.logger.debug('Live Components started via @fluxstack/live')
  },

  onServerStart: async (context: PluginContext) => {
    context.logger.debug('Live Components WebSocket ready on /api/live/ws')
  },

  // Antes de esperar os pedidos em andamento: SSE e long-polling não terminam sozinhos.
  onBeforeServerStop: async () => {
    await liveServer?.shutdown()
  },
}
