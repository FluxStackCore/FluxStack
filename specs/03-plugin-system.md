# 03 — Sistema de Plugins do FluxStack

**Local:** `core/framework/server.ts`, `core/plugins/`, `core/server/live/`, `core/build/`, `core/cli/`, `core/config/system/plugins.config.ts`.
**Conferido em:** 2026-12-31 (v1.26.0)
**Base:** `@fluxstack/plugin-kit` **0.5.0** (ver `../../fluxstack-live/specs/06-plugin-kit.md` para o runtime do toolkit).

Uso para quem escreve plugins: `LLMD/core/plugin-system.md` e `LLMD/resources/plugins-external.md`.

---

## 1. Conhecimento

### 1.1 Arquitetura em duas pontas

- **Toolkit** (`@fluxstack/plugin-kit`) — runtime genérico: `PluginManager`,
  `PluginExecutor`, `PluginRegistry` (ordem de carga, whitelist), `PluginDiscovery`. Genérico sobre `TConfig`.
- **App side** (`FluxStack/core/plugins/`) — um **shim** (`types.ts`) que especializa
  os tipos contra `FluxStackConfig` (`type Plugin = BasePlugin<FluxStackConfig>`), e `index.ts` re-exporta `PluginRegistry`/`PluginManager`/`PluginDiscovery`.
- **`FluxStackFramework`** (`core/framework/server.ts`) — orquestra tudo: registra
  plugins, instala os hooks no Elysia, faz error handling.

### 1.2 Registro de plugins — **MANUAL via `.use()`**

```ts
// app/server/index.ts
const framework = new FluxStackFramework()
  .use(swaggerPlugin.with({ intro: swaggerIntro, tags: swaggerTags, securitySchemes: swaggerSecuritySchemes }))
  .use(liveComponentsPlugin)
  .use(csrfProtectionPlugin) // plugin externo (npm)
  .use(staticFilesPlugin)
framework.use(rscPlugin).use(vitePlugin) // full-stack only
```

Não há descoberta automática: no bundle de produção `dist/node_modules/` não existe, e procurar plugins no disco
falhava em silêncio. **Todo plugin é importado e passado a `.use()`.**

**Whitelist:** `registerSync()` recusa com `PLUGIN_NOT_WHITELISTED` um plugin do npm fora de `PLUGINS_ALLOWED`. A origem
é deduzida do `name` do objeto: começa com `@` (menos `@fluxstack/live*`) ou `fluxstack-plugin-`, e a categoria não é
`built-in`. Um pacote npm com outro nome (o CSRF se chama `csrf-protection`) passa como plugin do projeto.
`PLUGINS_ENFORCE_NPM_WHITELIST=false` desliga a conferência.

### 1.3 Plugins built-in — `core/plugins/built-in/`

| Plugin            | Papel                                                          | Notas                                                     |
| ----------------- | -------------------------------------------------------------- | --------------------------------------------------------- |
| `rsc`             | páginas, cache, Server Actions                                 | priority 860 (antes do vite)                              |
| `vite`            | dev (proxy) + prod (arquivos do modo SPA)                      | priority 800                                              |
| `swagger`         | documentação em `/swagger`; textos do projeto por `.with()`    | priority 500                                              |
| `live-components` | comando `make:live` da CLI                                     | o plugin do servidor está em `core/server/live` (ver 1.5) |

O `proxy` do projeto (`defineProxy`, `core/server/proxy.ts`) tem prioridade 10000: roda antes de todos em `onBeforeRoute`.

`staticFilesPlugin` (`core/server/plugins/`) serve `public/` em `/api/static/*` e `uploads/` em `/api/uploads/*`.

### 1.4 Hooks de lifecycle (`core/framework/server.ts`)

**Boot:** `onConfigLoad` → `setup` → `onBeforeServerStart` → `onServerStart` →
`onAfterServerStart`, todos **antes** de abrir a porta.
**Request:** `onRequest` → `onRequestValidation` → `onBeforeRoute` → [handler] →
`onAfterRoute` → `onBeforeResponse` → `onResponseTransform` → `onResponse`.
**Erro:** `onError` (`handled = true` impede os plugins seguintes de rodar; a resposta segue sendo a do erro).
**Shutdown:** `onBeforeServerStop` → `onServerStop`.

- Erro em hook de início aborta o boot, com o nome do plugin no log (em `onConfigLoad` só é registrado). Erro em hook de requisição, inclusive no
  próprio `onError`, é registrado e não derruba o servidor. Em `onRequestValidation`, além disso, o pedido é recusado com 500.
- Respostas dadas cedo (página RSC, Vite, recusas) e erros não passam por `onResponseTransform`/`onResponse`.
- `onPluginRegister`/`onPluginUnregister` e os hooks de build existem nos tipos, mas nada os dispara para plugins
  registrados com `.use()`.

`PluginContext`: `{ config, logger, app, utils, clientHooks }` (`clientHooks.register` saiu na 1.27.0: não manda nada e registra
um erro com o nome do plugin). Prioridade: `highest` 1000, `high` 750, `normal` 500,
`low` 250, `lowest` 0 ou um número; dependências ordenadas por topological sort, e dependência ausente aborta o boot.
Lista completa: `LLMD/reference/plugin-hooks.md`.

### 1.5 `liveComponentsPlugin` — ponte com o realtime — `core/server/live/websocket-plugin.ts`

`setup()` pede os Live Components e as salas a `core/server/live/registry.ts` e cria o `LiveServer` com
`ElysiaTransport` (WebSocket, SSE e HTTP), registrando os auth providers pendentes (`registerAuthProvider`).

As listas são geradas na raiz do projeto, em `.fluxstack/` (`live-components.ts` e `live-rooms.ts`, por
`core/build/live-files.ts`), com imports por caminho relativo: o framework não escreve na própria pasta nem importa
o projeto pelo lugar em que ele próprio está (#116). Em **dev**, o `setup()` as refaz e o registro as lê do disco; o
`bun --watch` passa a vigiá-las, e é por isso que um componente ou uma sala em arquivo novo religa o servidor
(`core/dev/watch-live.ts` regrava a lista). No **build**, o pacote do servidor entra por `.fluxstack/index.ts`, que
importa `.fluxstack/live.ts` (entrega as listas ao registro, com `setLiveLists`) e depois `app/server/index.ts`: em
produção nada é gerado nem lido do disco. Rodando do código com `NODE_ENV=production`, sem build, valem as listas que
o último dev ou build deixou; sem elas, o servidor não liga e diz o que falta. Um pacote montado sem essa entrada
(`bun build app/server/index.ts`) também não liga: ali as listas do disco trariam outra cópia do `@fluxstack/live`.

### 1.6 Config declarativa — `core/config/system/` + `config/`

`defineConfig({ key: config.string/number/boolean/array/enum(...) })` (Laravel-style),
de `@core/config/define`. Composição em `core/config/system/fluxstack.config.ts`
(`type FluxStackConfig = typeof fluxStackConfig`). Validação em boot; tipos literais
preservados.

Os campos do framework moram em `core/config/system/` (#116): dentro de `core/` são importados por caminho relativo, e
`tests/unit/core/relative-imports.test.ts` impede a volta do `@config`. No projeto, `config/index.ts` (`@config`)
reexporta essas partes e soma as dele, e cada `config/system/<parte>.config.ts` só aponta para o arquivo de `core/`:
`@config/system/<parte>.config` continua valendo. O `upgrade` trata como conflito, com o que fazer, o arquivo de
`config/system/` em que o dono tinha mudado um padrão (`conflictAdvice`, `systemConfigPending`), e avisa no fim
quando o `config/index.ts` do dono troca uma parte do framework por outra (`replacedConfigPending`). O que o gerador
escolhe por projeto fica em `"fluxstack"` no `package.json` e é lido por `core/config/project.ts`: hoje, `typedLinks`.

Em `core/config/system/plugins.config.ts`, `allowedPlugins` (`PLUGINS_ALLOWED`) e a conferência da whitelist valem.

### 1.7 CLI — `core/cli/`

`command-registry.ts` (register com aliases/contexto) + `make:plugin`, `plugin:add` (auditoria + instalação + whitelist),
`plugin:remove`, `plugin:list`, `plugin:deps` e generators. Comandos definidos por plugins em `plugins/` entram
sozinhos na CLI, mas isso não os registra no servidor.

---

## 2. Pontos em aberto

| Prio | Item                                                                                                           |
| ---- | -------------------------------------------------------------------------------------------------------------- |
| ⚪   | `bun run build` não roda hooks de build: importar `app/server/index.ts` para ler os plugins subiria o servidor |
| 🟡   | A whitelist olha o `name` do plugin, não o pacote: um pacote npm pode escolher um nome que não é conferido     |

---

## 3. Ideias de melhoria

| Impacto | Ideia                                                                                                                                                                                                 |
| ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 🟡      | **Declarative mode** — `fluxstack.plugins: [...]` no `package.json`; o server importa e `.use()` automaticamente (elimina boilerplate em `index.ts`, sem reintroduzir filesystem discovery inseguro). |
| 🟡      | **Auto-detecção de manifest** no `.use()` — lê `plugin.json`/`package.json#fluxstack` (hooks/deps/priority).                                                                                          |
| 🟡      | **`plugin:graph`** na CLI — grafo de dependências (ASCII/JSON), detecta ciclos, debug de load order.                                                                                                  |
| 🟡      | **`onBeforeShutdown`** hook — cleanup ordenado de recursos async antes de `onServerStop`.                                                                                                             |
| 🟡      | **Config schema com Zod/Valibot** — melhores mensagens de erro/coerção vs `defineConfig` manual.                                                                                                      |
| 🟡      | **Endpoint `GET /api/__plugins`** — JSON de plugins carregados, deps, hooks, métricas (monitoring/debug).                                                                                             |
| ⚪      | **Hook hot-reload** (`onConfigReload`) + **timeout por-plugin** (`timeout?: number`).                                                                                                                 |
| ⚪      | **Middleware chain** estilo Express por hook (`framework.hook('onRequest').use(...)`).                                                                                                                |

---

## 4. Como adicionar um plugin

```ts
// 1. do npm: `bun run cli plugin:add @acme/fplugin-meu` (instala, audita e põe em PLUGINS_ALLOWED)
//    do projeto: `bun run cli make:plugin meu`
// 2. importar e registrar em app/server/index.ts:
import { meuPlugin } from '@acme/fplugin-meu'
framework.use(meuPlugin)
```

---

## 5. Arquivos-chave

`core/framework/server.ts` · `core/plugins/{index,types}.ts` ·
`core/plugins/built-in/{rsc,vite,swagger,live-components}/` · `core/server/plugins/static-files-plugin.ts` ·
`core/server/live/websocket-plugin.ts` · `core/build/{bundler,vite-plugins,clean,optimizer}.ts` ·
`core/cli/{index,command-registry,plugin-discovery}.ts` · `core/cli/commands/plugin-*.ts` ·
`core/config/system/{plugins,fluxstack}.config.ts`.
