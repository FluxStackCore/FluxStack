# 00 — Overview da app FluxStack

**Versão:** **v1.26.0** · conferido em **2026-12-31**

## Stack

| Camada      | Tecnologia                                                | Nota                                           |
| ----------- | --------------------------------------------------------- | ---------------------------------------------- |
| Runtime     | **Bun**                                                   | —                                              |
| Backend     | **Elysia 1.4**                                            | HTTP + WebSocket                               |
| Frontend    | **React 19** + **Vite 8** + **Tailwind 4**                | RSC por padrão; SPA com `RSC_ENABLED=false`    |
| SSR         | **RSC** (`@vitejs/plugin-rsc`)                            | 3 ambientes rsc/ssr/client                     |
| Type-safety | **Eden Treaty**                                           | server → client                                |
| Realtime    | `@fluxstack/live` **0.13.0**                              | via `liveComponentsPlugin` + `ElysiaTransport` |
| Auth (REST) | Guards + Providers (Laravel-inspired)                     | SessionGuard + TokenGuard                      |
| Plugins     | `@fluxstack/plugin-kit` **0.5.0**                         | registro manual `.use()`                       |
| Qualidade   | **Biome** 2, **TypeScript 6.0**, **Vitest 5**, Playwright | `bun run lint` / `format`                      |

## Modos de execução — `app/server/index.ts`

Via `FLUXSTACK_MODE` / `appConfig.mode`:

- **full-stack** (padrão) — Backend + Vite + RSC + LiveComponents, tudo pela porta 3000.
- **backend-only** — Backend + LiveComponents (sem Vite/RSC).
- **frontend-only** — só o Vite, a partir do core (`core/client/standalone-entry.ts`). Serve ao modo SPA: com RSC as páginas respondem 404.

Bootstrap (`app/server/index.ts`):

```ts
const framework = new FluxStackFramework()
  .use(swaggerPlugin.with({ intro: swaggerIntro, tags: swaggerTags, securitySchemes: swaggerSecuritySchemes }))
  .use(liveComponentsPlugin)
  .use(csrfProtectionPlugin)
  .use(staticFilesPlugin) // /api/static/* e /api/uploads/*

setRscCacheDriver(cacheManager.driver()) // onde ficam as páginas e os dados em cache

if (appConfig.mode !== 'backend-only') {
  framework.use(rscPlugin) // priority 860 — intercepta páginas antes do vite
  framework.use(vitePlugin) // priority 800
}
framework.routes(appInstance)
await framework.listen()
```

`listen()` roda os hooks de início (`setup`, `onBeforeServerStart`, `onServerStart`, `onAfterServerStart`) **antes** de
abrir a porta; erro em qualquer um deles aborta o boot.

## Estrutura

```
FluxStack/
├── app/
│   ├── server/              # Backend Elysia → spec 01
│   │   ├── index.ts         # bootstrap + .use(plugins)
│   │   ├── app.ts           # instância Elysia + export do tipo (Eden)
│   │   ├── auth/            # AuthManager, guards/, providers/, sessions/, middleware
│   │   ├── action.ts        # o que usar dentro de Server Actions
│   │   ├── cache/           # CacheManager, drivers (memória, disco, híbrido), cached/cachedComponent
│   │   ├── controllers/     # users.controller
│   │   ├── live/            # 8 Live Components + rooms/ (5 typed rooms)
│   │   └── routes/          # auth / users / room / monitoring
│   ├── client/src/          # Frontend → spec 02
│   │   ├── framework/       # entry.{rsc,ssr,browser}, RscRoot, rotas por arquivo, navegação, actions
│   │   ├── live/            # demos dos Live Components
│   │   ├── pages/           # páginas file-based
│   │   ├── lib/eden-api.ts  # Eden Treaty client
│   │   └── App.tsx, main.tsx # modo SPA (só com RSC_ENABLED=false)
│   └── shared/              # tipos e nomes de salas usados dos dois lados
├── core/                    # Framework interno → spec 03
│   ├── framework/server.ts  # FluxStackFramework (plugins, hooks, middleware)
│   ├── plugins/             # plugin-kit shim + built-in/{rsc,vite,swagger,live-components}
│   ├── server/live/         # liveComponentsPlugin (integra @fluxstack/live)
│   ├── server/plugins/      # staticFilesPlugin
│   ├── server/jobs/, after.ts # tarefas em segundo plano
│   ├── server/monitoring/   # id do pedido, métricas, onError
│   ├── build/               # bundler, prerender, vite-plugins
│   └── cli/                 # comandos + generators + comandos de plugins/
├── config/                  # a configuração do projeto e os textos de /swagger; reexporta a de core/config/system/
└── LLMD/                    # guias de uso (não vão para os projetos criados)
```

## Onde olhar para cada coisa

- **"Como crio uma rota REST / uso o Eden?"** → `01-backend.md`.
- **"Como escrevo uma página? SSR ou SPA? como Live convive com server components?"** → `02-frontend-rsc.md`.
- **"Como funciona o sistema de plugins? como adiciono um plugin?"** → `03-plugin-system.md`.
- **"Por que um texto antigo diz X mas o código faz Y?"** → `04-stale-knowledge.md`.
- **Live Components (o framework realtime em si)** → `../../fluxstack-live/specs/`.
