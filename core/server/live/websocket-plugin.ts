// FluxStack Live Components Plugin — delegates to @fluxstack/live

import { LiveServer } from '@fluxstack/live'
import type { LiveAuthProvider, LiveRoomClass, LiveServerOptions } from '@fluxstack/live'
import { ElysiaTransport } from '@fluxstack/live/elysia'
import type { Plugin, PluginContext } from '../../plugins/types'
import { getElysiaApp } from '../../plugins/host-app'
import { canUseLiveApi } from './http-access'
import { pluginsConfig } from '../../config/system/index'
import { resolveClientIP, trustedProxyHops } from '../../utils/client-ip'
import path from 'path'
import { writeLiveFiles } from '../../build/live-files'
import { loadLiveLists } from './registry'
import { findRoomClasses } from './room-classes'
import { setLiveServer } from './live-server'
import { observeAction } from '../monitoring/index'
import { logger } from '../../utils/logger/index'
import { devTools } from '../../utils/dev-tools'

const MB = 1024 * 1024

/** Só neste módulo, no processo do servidor. No app, use `getLiveServer()`, que vale também em Server Actions. */
export let liveServer: LiveServer | null = null

// Queue for auth providers registered before LiveServer is created
export const pendingAuthProviders: LiveAuthProvider[] = []
// Queue for room classes registered before LiveServer is created
export const pendingRoomClasses: LiveRoomClass[] = []

/** O limite de upload de quem não entrou é por IP: atrás de proxy, o do visitante. */
const getRemoteAddress = (request: Request, socketAddress: string) =>
  resolveClientIP(request, { trustProxy: trustedProxyHops(), socketAddress })

/** O que os Live Components de vários servidores dividem. Guia: LLMD/resources/several-servers.md */
export type BetweenServers = Pick<LiveServerOptions, 'cluster' | 'roomPubSub' | 'relayRoomEvents' | 'shareRoomState'>

const withServers = (between: BetweenServers): Plugin => ({
  name: 'live-components',
  version: '2.0.0',
  description: 'Live Components em tempo real, com o @fluxstack/live',
  author: 'FluxStack Team',
  priority: 'normal',
  category: 'core',
  tags: ['websocket', 'real-time', 'live-components'],

  setup: async (context: PluginContext) => {
    if ((between.relayRoomEvents || between.shareRoomState) && !between.roomPubSub) {
      throw new Error(
        'liveComponentsPlugin.with(): relayRoomEvents e shareRoomState precisam de roomPubSub, como o RedisRoomAdapter',
      )
    }
    const isProd = process.env.NODE_ENV === 'production'
    const componentsPath = path.join(process.cwd(), 'app', 'server', 'live')

    // Em dev, refaz as listas de componentes e de salas a partir do disco. Em produção app/server/live não existe:
    // as listas foram geradas no build e vieram no pacote do servidor (ver ./registry.ts).
    if (!isProd) {
      writeLiveFiles()
    }
    const { components: liveComponentClasses, rooms: liveRoomModules } = await loadLiveLists()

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
      rateLimitRefillRate: pluginsConfig.liveMessagesPerSecond,
      rateLimitMaxTokens: pluginsConfig.liveMessagesPerSecond * 2,
      fileUpload: {
        // A pasta e o endereço em que o staticFilesPlugin serve os arquivos recebidos
        uploadsDir: pluginsConfig.staticUploadsDir,
        publicPath: '/api/uploads',
        maxUploadSize: pluginsConfig.liveUploadMaxFileMb * MB,
        maxBytesPerUser: pluginsConfig.liveUploadUserMbPerDay * MB,
        maxBytesPerIp: pluginsConfig.liveUploadIpMbPerDay * MB,
      },
      rooms: [...findRoomClasses(liveRoomModules), ...pendingRoomClasses],
      components: liveComponentClasses,
      wrapAction: observeAction,
      onRefused: (refusal) => devTools.current?.refused(refusal),
      logger,
      ...between,
    })

    setLiveServer(liveServer)

    // Replay any auth providers that were registered before setup()
    for (const provider of pendingAuthProviders) {
      liveServer.useAuth(provider)
    }
    pendingAuthProviders.length = 0
    pendingRoomClasses.length = 0

    await liveServer.start()
    context.logger.debug('Live Components iniciados com o @fluxstack/live')
  },

  onServerStart: async (context: PluginContext) => {
    context.logger.debug('WebSocket dos Live Components em /api/live/ws')
  },

  // Antes de esperar os pedidos em andamento: SSE e long-polling não terminam sozinhos.
  onBeforeServerStop: async () => {
    await liveServer?.shutdown()
  },
})

/**
 * `.use(liveComponentsPlugin)`: um servidor. Com vários atrás de um balanceador, `.use(liveComponentsPlugin.with({ cluster,
 * roomPubSub, relayRoomEvents: true, shareRoomState: true }))` liga as salas e os singletons de um aos dos outros.
 */
export const liveComponentsPlugin: Plugin & { with(between: BetweenServers): Plugin } = Object.assign(withServers({}), {
  with: withServers,
})
