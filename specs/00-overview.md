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
│   │   ├── framework/       # LivePage e LiveShell, com a cara do site; o resto só aponta para core/client/framework/
│   │   ├── live/            # demos dos Live Components
│   │   ├── pages/           # páginas file-based
│   │   ├── lib/eden-api.ts  # Eden Treaty client
│   │   └── App.tsx, main.tsx # modo SPA (só com RSC_ENABLED=false)
│   └── shared/              # tipos e nomes de salas usados dos dois lados
├── core/                    # o framework, publicado como o pacote fluxstack → spec 03
│   ├── client/framework/    # entry.{rsc,ssr,browser}, RscRoot, rotas por arquivo, navegação, actions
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

## O core não depende de onde está

Neste repositório o framework é a pasta `core/`, lida direto pelo app; no projeto criado, é o pacote
`node_modules/fluxstack` (#116). As regras que deixam o mesmo código servir aos dois, com um teste para cada uma:

| Regra | Como se escreve | Teste |
| --- | --- | --- |
| Um arquivo do core acha outro por caminho relativo, e não por `@core/*` | `import { x } from '../utils/x'` | `tests/unit/core/relative-imports.test.ts` |
| O core não importa arquivo do projeto, nem por apelido (`@server/...`) nem com `../../app` | `importFromProject('app/server/index.ts')`, de `core/utils/project.ts`; os tipos, num contrato mínimo dentro do core | idem |
| A pasta do projeto é aquela em que o comando roda | `process.cwd()`; para comparar com o caminho que o Vite ou o Bun dá a um arquivo, `projectRoot()`, de `core/utils/project.ts`, que resolve a junção do Windows. No Vite, que pode ser chamado de outra pasta, é a do `vite.config.ts`: `fluxstackVitePlugins(import.meta.dirname)` | `tests/unit/core/own-location.test.ts`, `tests/integration/build/linked-folder.test.ts` |
| Um arquivo do framework é vizinho do módulo, e não filho de `core/` no projeto | `join(import.meta.dirname, '../dev/start.ts')`, com `import.meta.dirname` direto na chamada | idem |
| O `vite build` roda no Bun: o Node.js recusa TypeScript vindo de `node_modules` | `viteBuildCommand()`, em `core/build/bundler.ts` | `tests/integration/build/vite-runtime.test.ts` |

Fica de fora `core/templates/`, que é o gerador e o `upgrade` e sai em `create-fluxstack`: nenhum outro arquivo do core o
importa ao carregar.

Dois comportamentos mudam com o lugar, e o código já conta com isso: o `bun --watch` não vigia nenhum arquivo de
`node_modules` (por isso o `dev` religa regravando `.fluxstack/restart.ts`, do projeto), e quem diz de qual arquivo
veio uma linha do log pula as bibliotecas de `node_modules`, menos os arquivos do próprio framework.

## O pacote `fluxstack`

A raiz do pacote é a própria pasta `core/` (`core/package.json`): TypeScript puro, sem build, só para Bun. O
`create-fluxstack` leva só o modelo (`app/`, `config/` e os arquivos da raiz), o gerador e o `upgrade`.

- A versão é a do `create-fluxstack`: mudou uma, mude a outra. Publique o `fluxstack` primeiro: o projeto criado o pede ao
  npm, com `~` e essa versão.
- No projeto, `@core/*` continua valendo: `pointToPackage()`, em `core/templates/create-project.ts`, aponta o
  `tsconfig.json`, o `vite.config.ts` e os arquivos de `config/system/` para o pacote. Os scripts chamam `flux`, o executável dele.
- O projeto guarda a versão do modelo em `"fluxstack": { "template" }`, no `package.json`. O pacote 1.27.x exige um modelo da
  1.27, e o `dev` e o `build` param se não for (`core/cli/template-check.ts`). Por isso uma correção, que chega só por
  `bun update`, não pode depender de mudança em `app/` ou `config/`.
- O que o core importa está declarado ali, com a mesma versão do `package.json` da raiz. `elysia`, `react`, `react-dom`,
  `vite`, `@vitejs/plugin-rsc`, `@sinclair/typebox` e os `@fluxstack/live*` são `peerDependencies`: o projeto os declara, e há uma cópia só.
- O `tsc` do projeto confere os arquivos do pacote com as regras do projeto, e um erro ali a pessoa não corrige. Por isso o
  `bun run check:strict` é mais rígido que o `tsconfig.json` do modelo.
- Um caminho pode ser `core/x` ou `node_modules/fluxstack/x`: `frameworkPath()`, de `core/utils/framework-path.ts`,
  reconhece os dois. Sem isso a fronteira do build deixaria a configuração do servidor chegar ao navegador.

As telas do framework (`core/client/framework/`) têm regras a mais, porque o Vite, o plugin do RSC e o Tailwind tratam
diferente o que vem de `node_modules`. Quem cuida disso é `core/build/framework-files.ts`:

- `app/client/src/framework/` guarda um arquivo de uma linha (`export * from '@core/client/framework/RscLink'`) para cada
  um que as páginas importam. Dois são do projeto, porque têm a cara do site: `LivePage.tsx` e `LiveShell.tsx`.
- Caminho de arquivo do projeto parte da raiz do Vite (`app/client`): `import.meta.glob('/src/pages/**')` e
  `import '/src/index.css'`.
- Nenhuma classe do Tailwind, que no projeto não as leria: o estilo das telas padrão está em `default-screen.css`, com
  nomes próprios. E nenhum `style` no que sai no HTML: uma `Content-Security-Policy` sem `'unsafe-inline'` em `style-src`
  o bloqueia.
- Um import do framework (`@core/...`) vira caminho antes de o plugin do RSC vê-lo. Pelo nome ele seria outro módulo, e um
  contexto do React teria duas cópias. O ensaio confere, no dev, que o navegador não carrega nenhum arquivo duas vezes.
- As entradas e a divisão dos arquivos do navegador vêm de `rscOptions()`, no `vite.config.ts` do projeto.

`tests/unit/core/build/framework-files.test.ts` confere essas regras.

Um projeto da 1.26 ou de antes, com a cópia em `core/`, passa para o pacote pelo `upgrade`
([o que ele faz](../LLMD/reference/cli-commands.md#upgrade)). O ensaio dele cria um projeto com a versão que está no npm,
desiste de uma atualização, atualiza e usa o site, com os dois pacotes vindos de um npm local:

```bash
bun run check:upgrade --edit-core             # da 1.26.0, com core/ e config/system mudados pelo dono
bun run check:upgrade --from 1.23.2 --mode spa --port 4610
bun run check:upgrade --db postgres           # a conta e a migração continuam no banco
```

`tests/unit/core/framework-package.test.ts` confere essas regras. O ensaio prova o resto: empacota os dois, cria um projeto e
o usa, no dev, no build e em produção, também num navegador; troca o pacote por um de número maior e por um de outro modelo.

```bash
bun run check:project                         # páginas no servidor
bun run check:project --mode spa --port 4610
bun run check:project --db sqlite --docker    # e as duas imagens Docker
```

O navegador é o do Playwright (`bunx playwright install chromium`) ou, sem ele, o Chrome ou o Edge da máquina, e quem o abre é
o Node (`scripts/visit-in-browser.mjs`). Para usar à mão
um projeto com o framework deste commit, que ainda não está no npm:

```bash
bun create-fluxstack.ts ../meu-app --no-install
bun scripts/local-framework.ts ../meu-app
```

As bibliotecas que só o framework usa (`winston`, `commander`...) não entram no `package.json` do projeto: chegam com o
pacote. Que nenhuma falte em `core/package.json`, quem garante é o teste: no ensaio, uma que também chega por outra
biblioteca não faz falta.

## Onde olhar para cada coisa

- **"Como crio uma rota REST / uso o Eden?"** → `01-backend.md`.
- **"Como escrevo uma página? SSR ou SPA? como Live convive com server components?"** → `02-frontend-rsc.md`.
- **"Como funciona o sistema de plugins? como adiciono um plugin?"** → `03-plugin-system.md`.
- **"Por que um texto antigo diz X mas o código faz Y?"** → `04-stale-knowledge.md`.
- **Live Components (o framework realtime em si)** → `../../fluxstack-live/specs/`.
