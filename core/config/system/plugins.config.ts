/**
 * Plugins Configuration
 * Declarative plugin management configuration
 */

import { defineConfig, config, integerBetween } from '../define'
import { TEST_UPLOADS_DIR } from '../../utils/test-uploads'

export const pluginsConfig = defineConfig({
  allowedPlugins: config.array('PLUGINS_ALLOWED', []),

  // Enforça a whitelist de plugins npm no registro (.use()).
  // Secure-by-default: um plugin npm (escopo @.../ ou fluxstack-plugin-*) precisa
  // estar em PLUGINS_ALLOWED. false = confia em todo plugin .use()-d (monorepo interno).
  enforceNpmWhitelist: config.boolean('PLUGINS_ENFORCE_NPM_WHITELIST', true),

  // Em produção a lista das rotas só fica pública se for pedido.
  swaggerEnabled: config.boolean('SWAGGER_ENABLED', process.env.NODE_ENV !== 'production'),
  swaggerTitle: config.string('SWAGGER_TITLE', 'FluxStack API'),
  /** Sem valor: a do app (APP_VERSION). */
  swaggerVersion: config.string('SWAGGER_VERSION', ''),
  swaggerDescription: config.string('SWAGGER_DESCRIPTION', ''),
  swaggerPath: config.string('SWAGGER_PATH', '/swagger'),

  swaggerExcludePaths: config.array('SWAGGER_EXCLUDE_PATHS', []),

  swaggerServers: config.string('SWAGGER_SERVERS', ''),

  swaggerPersistAuthorization: config.boolean('SWAGGER_PERSIST_AUTH', true),
  swaggerDisplayRequestDuration: config.boolean('SWAGGER_DISPLAY_DURATION', true),
  swaggerEnableFilter: config.boolean('SWAGGER_ENABLE_FILTER', true),
  swaggerShowExtensions: config.boolean('SWAGGER_SHOW_EXTENSIONS', true),
  swaggerTryItOutEnabled: config.boolean('SWAGGER_TRY_IT_OUT', true),

  swaggerAuthEnabled: config.boolean('SWAGGER_AUTH_ENABLED', false),
  swaggerAuthUsername: config.string('SWAGGER_AUTH_USERNAME', 'admin'),
  swaggerAuthPassword: config.string('SWAGGER_AUTH_PASSWORD', ''),

  staticFilesEnabled: config.boolean('STATIC_FILES_ENABLED', true),
  staticPublicDir: config.string('STATIC_PUBLIC_DIR', 'public'),
  /** Nos testes, uma pasta temporária: eles não deixam arquivo em `uploads/`. */
  staticUploadsDir: config.string('STATIC_UPLOADS_DIR', process.env.NODE_ENV === 'test' ? TEST_UPLOADS_DIR : 'uploads'),
  /** Anexos de `savePrivateUpload`: nenhuma rota do framework os serve. Em `data/`, que no Docker já é um volume. */
  privateUploadsDir: config.string(
    'PRIVATE_UPLOADS_DIR',
    process.env.NODE_ENV === 'test' ? `${TEST_UPLOADS_DIR}-private` : 'data/private',
  ),
  staticCacheMaxAge: config.number('STATIC_CACHE_MAX_AGE', 31536000),
  staticEnableUploads: config.boolean('STATIC_ENABLE_UPLOADS', true),
  staticEnablePublic: config.boolean('STATIC_ENABLE_PUBLIC', true),

  viteEnabled: config.boolean('VITE_PLUGIN_ENABLED', true),
  viteExcludePaths: config.array('VITE_EXCLUDE_PATHS', ['/api', '/swagger']),

  // SSR (server-side rendering das rotas de página). Off por padrão: ligar
  // troca o SPA vazio do `/` por HTML pré-renderizado + hydration.
  // RSC (React Server Components) — modo de renderização PADRÃO do FluxStack.
  // Server components (0 JS) + client islands (Live Components) servidos pelo
  // proxy interno. Para usar SPA puro, defina RSC_ENABLED=false no .env.
  // Requer o rsc() no vite.config (também lê RSC_ENABLED). Ver core/plugins/built-in/rsc.
  rscEnabled: config.boolean('RSC_ENABLED', true),

  // Live Components: transporte SSE (Server-Sent Events + POST) em paralelo ao
  // WebSocket. Clientes com VITE_LIVE_TRANSPORT=sse|auto usam. Rotas:
  // GET /api/live/sse e POST /api/live/sse/send. Ver
  // https://github.com/FluxStackCore/fluxstack-live/blob/main/specs/07-transports.md
  liveSseEnabled: config.boolean('LIVE_SSE_ENABLED', true),

  // Live Components: transporte HTTP puro (long-polling + POST) — último recurso
  // quando nem WebSocket nem SSE passam. Rotas: GET /api/live/http, GET /poll,
  // POST /send e POST /close. O modo 'auto' do cliente chega nele sozinho.
  liveHttpEnabled: config.boolean('LIVE_HTTP_ENABLED', true),

  // Limites do envio de arquivos pelos Live Components, em MB. O `static upload` de cada componente pode pedir menos.
  // 0 numa cota não aceita nada dela. O arquivo não passa de 1024 porque fica na memória enquanto chega.
  // Mensagens por segundo de cada conexão, com o dobro de folga. Acima disso, a action é recusada com RATE_LIMITED.
  liveMessagesPerSecond: integerBetween('LIVE_MESSAGES_PER_SECOND', 150, 1),
  liveUploadMaxFileMb: integerBetween('LIVE_UPLOAD_MAX_FILE_MB', 50, 1, 1024),
  liveUploadUserMbPerDay: integerBetween('LIVE_UPLOAD_USER_MB_PER_DAY', 500, 0), // quem entrou
  liveUploadIpMbPerDay: integerBetween('LIVE_UPLOAD_IP_MB_PER_DAY', 500, 0), // quem não entrou, por IP

  // Quem pode usar as rotas HTTP de sala e de estatísticas (/api/rooms/*, /api/live/stats...):
  // pedidos com `Authorization: Bearer <LIVE_API_TOKEN>`. Sem token definido, elas funcionam
  // em desenvolvimento e respondem 403 em produção.
  liveApiToken: config.string('LIVE_API_TOKEN', ''),

  // Cache de página do SSR/RSC — evita re-renderizar a mesma rota a cada request.
  // Model Next: o HTML é user-agnostic (token só no cookie) → cacheável em CDN.
  // O STORAGE é PROGRAMÁVEL pelo dev: implemente `CacheDriver` (qualquer storage
  // que quiser) e injete via setRscCacheDriver(new SeuDriver()) antes de .use().
  // Sem driver programado → usa o de cache padrão do app (memory). O framework
  // é neutro: não conhece Redis/etc. Bypass: query, sessão autenticada, e DEV.
  // Ligado por padrão em produção. Ver core/plugins/built-in/rsc/{cache,serve}.ts
  // (requests com Authorization/cookie de sessão nunca usam o cache compartilhado).
  rscCacheEnabled: config.boolean('RSC_CACHE_ENABLED', true),
  // Gera as páginas no `bun run build`. Desligue se o build não alcança o banco.
  rscPrerender: config.boolean('RSC_PRERENDER', true),
  /** `/sitemap.xml` e `/robots.txt` automáticos. Um arquivo em app/client/public ou uma rota sua tem preferência. */
  rscSitemap: config.boolean('RSC_SITEMAP', true),
  rscCacheTtl: config.number('RSC_CACHE_TTL', 60), // segundos (server + s-maxage CDN)
  rscCacheSwr: config.number('RSC_CACHE_SWR', 60), // página vencida ainda sai enquanto é remontada (servidor e CDN)
  rscCacheMaxEntryBytes: config.number('RSC_CACHE_MAX_ENTRY_BYTES', 1000000),
  rscCacheBrowserMaxAge: config.number('RSC_CACHE_BROWSER_MAX_AGE', 0), // 0 = browser revalida via ETag

  // Server Actions ('use server'). Ver https://github.com/FluxStackCore/FluxStack/blob/main/LLMD/resources/server-actions.md
  rscActionsMaxBodyBytes: config.number('RSC_ACTIONS_MAX_BODY_BYTES', 1_048_576),
  // Endereço público do site, se o proxy troca o Host e TRUST_PROXY não está ligado.
  rscActionsAllowedOrigins: config.array('RSC_ACTIONS_ALLOWED_ORIGINS', []),
})

export type PluginsConfig = typeof pluginsConfig

export default pluginsConfig
