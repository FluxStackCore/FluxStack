/**
 * FluxStack Application Server Entry Point
 *
 * Modos (via FLUXSTACK_MODE ou appConfig.mode):
 * - full-stack: Backend + Vite + LiveComponents (padrão)
 * - backend-only: Backend + LiveComponents (sem Vite)
 *
 * Frontend-only roda direto do framework (@core/client/standalone-entry)
 *
 * Docs (backend, plugins, páginas): https://github.com/FluxStackCore/FluxStack/tree/main/specs
 */

import { FluxStackFramework, staticFilesPlugin } from '@core/server'
import { vitePlugin } from '@core/plugins/built-in/vite'
import { rscPlugin, setRscCacheDriver } from '@core/plugins/built-in/rsc'
import { swaggerPlugin } from '@core/plugins/built-in/swagger'
import { liveComponentsPlugin, registerAuthProvider } from '@core/server/live'
import { appInstance } from '@server/app'
import { appConfig } from '@config'
import { swaggerIntro, swaggerSecuritySchemes, swaggerTags } from '@config/system/swagger.config'
import { cacheManager } from '@server/cache'

// External plugins — registered explicitly via .use() so the bundler
// includes them statically. Auto-discovery via node_modules/ was removed
// in @fluxstack/plugin-kit@0.4.0 because it broke silently in production
// bundles (dist/node_modules/ does not exist). Every plugin the app
// wants to enable must be imported + `.use()`-d here.
import { csrfProtectionPlugin } from '@fluxstack/plugin-csrf-protection'

// Auth provider para Live Components
import { DevAuthProvider, shouldEnableDevAuth } from './auth/DevAuthProvider'

// Auth system (Guard + Provider, Laravel-inspired)
import { initAuth } from '@server/auth'
import { firstAdmin } from '@server/auth/firstAdmin'
import { SessionLiveAuth } from '@server/auth/live'

// Tarefas em segundo plano. Na fila só da memória, somem ao reiniciar: ver app/server/background.ts
import '@server/background'
import '@server/jobs'

// Provider de desenvolvimento (tokens estáticos admin-token/user-token/mod-token).
// NUNCA em produção (NODE_ENV=production desliga sem override); em dev/test pode
// ser desligado com DEV_AUTH_ENABLED=false. Projetos gerados pelo create-fluxstack
// copiam este arquivo, então herdam a mesma trava.
if (shouldEnableDevAuth()) {
  registerAuthProvider(new DevAuthProvider())
}

// Contas e sessões ficam na memória e somem ao reiniciar. Para guardar: initAuth({ provider, sessionStore })
// https://github.com/FluxStackCore/FluxStack/blob/main/LLMD/resources/database.md
initAuth()
// O primeiro administrador, com AUTH_ADMIN_EMAIL e AUTH_ADMIN_PASSWORD no ambiente
await firstAdmin()

// Do que o site precisa para atender (GET /api/ready): ver app/server/ready.ts
//   ready.check('banco', () => db().query('SELECT 1').get())

// Mandar os erros do servidor a um serviço (Sentry etc.):
//   import { onError } from '@core/server/monitoring'
//   onError((error, { source, name, requestId }) => Sentry.captureException(error, { tags: { source, name, requestId } }))

// Redirecionar, levar ao login quem não entrou, pôr cabeçalhos: crie app/server/proxy.ts e registre com .use(proxy)
// https://github.com/FluxStackCore/FluxStack/blob/main/LLMD/resources/request-rules.md

const framework = new FluxStackFramework()
  // Os textos de /swagger (introdução e grupos das rotas) são do projeto: config/system/swagger.config.ts
  .use(swaggerPlugin.with({ intro: swaggerIntro, tags: swaggerTags, securitySchemes: swaggerSecuritySchemes }))
  .use(liveComponentsPlugin)
  .use(csrfProtectionPlugin)
  // /api/static/* (pasta public/) e /api/uploads/* (arquivos enviados pelo LiveUpload)
  .use(staticFilesPlugin)

// Storage do cache (páginas e `cached()`) é PROGRAMÁVEL: implemente `CacheDriver` (qualquer
// storage) e injete-o aqui. O core não conhece os drivers do app: por padrão
// injetamos o driver default do cacheManager (memory). Troque à vontade —
// exemplos prontos: MemoryCacheDriver, FileCacheDriver, HybridCacheDriver.
//
//   import { HybridCacheDriver } from '@server/cache'
//   setRscCacheDriver(new HybridCacheDriver({ dir: '.cache/pages', maxEntries: 50_000 }))
//
setRscCacheDriver(cacheManager.driver())

// Vite + RSC apenas em full-stack. O rscPlugin (priority 860) intercepta rotas
// de página antes do vite (800); só age se RSC_ENABLED=true. RSC é o modo SSR
// oficial.
if (appConfig.mode !== 'backend-only') {
  framework.use(rscPlugin)
  framework.use(vitePlugin)
}

// Quem entrou no site está logado nos Live Components. Por último: as regras de sala e de action
// (`authorizeRoom`, `authorizeAction`) são as do primeiro provider registrado, que pode ser um seu.
registerAuthProvider(new SessionLiveAuth())

framework.routes(appInstance)
await framework.listen()

export const app = framework
