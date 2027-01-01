# FluxStack — contexto para IAs

Framework full-stack em TypeScript: Bun + Elysia no servidor, React 19 com páginas renderizadas no
servidor (RSC), Eden Treaty na API e Live Components para tempo real. Versão em
`core/utils/version.ts`; mudanças em [`CHANGELOG.md`](./CHANGELOG.md).

Este arquivo e a pasta `LLMD/` não vão para os projetos criados: o gerador
(`core/templates/create-project.ts`) escreve um `CLAUDE.md` próprio neles.

## Onde ler mais

| Assunto | Arquivo |
| --- | --- |
| Índice das docs | [`LLMD/INDEX.md`](./LLMD/INDEX.md) |
| Tutorial, do zero ao deploy | [`LLMD/guides/tutorial.md`](./LLMD/guides/tutorial.md) |
| Para quem vem do Next.js | [`LLMD/guides/vindo-do-next.md`](./LLMD/guides/vindo-do-next.md) |
| Backend, páginas e plugins, conferidos no código | [`specs/`](./specs/README.md) |
| Rotas e Eden Treaty | [`LLMD/resources/routes-eden.md`](./LLMD/resources/routes-eden.md) |
| Cache de página e de dados | [`LLMD/resources/page-cache.md`](./LLMD/resources/page-cache.md) |
| Server Actions | [`LLMD/resources/server-actions.md`](./LLMD/resources/server-actions.md) |
| Tarefas em segundo plano e `after()` | [`LLMD/resources/background-jobs.md`](./LLMD/resources/background-jobs.md) |
| Publicar: Docker e plataformas | [`LLMD/resources/deploy.md`](./LLMD/resources/deploy.md) |
| Métricas, id do pedido e erros | [`LLMD/resources/monitoring.md`](./LLMD/resources/monitoring.md) |
| Live Components e salas | [`live-components.md`](./LLMD/resources/live-components.md), [`live-rooms.md`](./LLMD/resources/live-rooms.md) |
| Pacotes `@fluxstack/live*` | [`../fluxstack-live/specs/`](../fluxstack-live/specs/README.md) |

## Comandos

```bash
bun run dev              # tudo em http://localhost:3000 (páginas, API e /swagger)
bun run dev:backend      # só o servidor
bun run dev:frontend     # só o Vite (modo SPA; com RSC as páginas precisam do servidor)
bun run build            # build de produção; gera também as páginas estáticas
bun run start            # roda o build

bunx vitest run          # testes unitários e de integração
bun run test:e2e         # Playwright
bunx tsc --noEmit        # tipos
bun run check:strict     # tipos com regras mais rígidas em core/ e tests/unit
bun run check:upgrade    # cria um projeto com a versão do npm e o atualiza para este código; desiste, aceita e usa o site (--edit-core, --from 1.23.2)
bun run check:project    # empacota este código, cria um projeto e o usa: tipos, testes, dev, build e produção (--db sqlite --docker, --mode spa)
bun run check:speed      # páginas e build contra a última versão do npm, lado a lado: ficou mais lento?
bun run check:any        # falha se surgir um `any` novo (teto: 0)
bun run lint             # Biome
bun run format           # Biome, grava a formatação
```

## Pastas

```
app/server/      rotas (routes/), regras (controllers/), auth/, cache/, Live Components (live/), tarefas (jobs/)
app/client/src/  páginas (pages/), componentes de Live (live/), framework/ (LivePage e LiveShell; o resto só aponta para core/client/framework/)
app/shared/      tipos usados dos dois lados
config/          configuração do projeto (config/*.config.ts) e textos de /swagger; reexporta a do framework
core/            o framework: servidor, telas e entradas do RSC (client/framework/), plugins embutidos, CLI, build, gerador de projetos
core/config/system/  campos e padrões da configuração do framework, lidos do .env e conferidos no boot
tests/           unit/, integration/, e2e/
```

`app/` e `config/` são copiados para os projetos novos: um exemplo ruim aqui vira código ruim em todos eles.
`core/` é publicado como o pacote `fluxstack` e chega aos projetos em `node_modules`; `@core/*` aponta para ele lá, e para
`core/` aqui. Uma correção (1.27.1) chega só pelo pacote: não pode depender de mudança em `app/` ou `config/`.

## Como as partes se ligam

- **Entrada:** `app/server/index.ts` registra os plugins com `.use()` e as rotas de `app/server/app.ts`.
  Não há descoberta automática. Plugin do npm também precisa estar em `PLUGINS_ALLOWED`.
- **Páginas:** cada arquivo em minúsculas de `app/client/src/pages/` é uma rota (`blog/[slug].tsx` →
  `/blog/:slug`). `_layout`, `_loading`, `_error` e `_not-found` valem para a pasta. O padrão é RSC;
  `RSC_ENABLED=false` volta para SPA.
- **HTML igual para todos:** as páginas ficam em cache compartilhado. Dado do usuário logado não entra no HTML: a tela
  o pede depois (`useSessionUser`), ou a página declara `export const cache = false` e usa `currentUser()` (`@server/page`).
  Com `export const cache = { tags }` a cópia serve também a quem está logado; quem grava chama `revalidateTag`.
- **API:** rotas Elysia em `app/server/routes/`, consumidas com `api` de `app/client/src/lib/eden-api.ts`.
- **Login no Live:** quem entrou no site está em `this.$auth` (`app/server/auth/live.ts`).
- **Tempo real:** Live Components por SSE, com queda para HTTP. `VITE_LIVE_TRANSPORT=websocket` dá a menor latência.

## Regras

- Ambiente só por `config/`, com `config.string/number/boolean/array/enum`; não use `process.env` em `app/`.
  Campo novo do framework entra em `core/config/system/`.
- Dentro de `core/`, um arquivo importa outro por caminho relativo, nunca por apelido (`@core`, `@config`, `@server`...),
  e não importa arquivo do projeto: o core é um pacote, fora da pasta do projeto (#116). Os apelidos são para
  `app/`, `config/` e `plugins/`. `tests/unit/core/relative-imports.test.ts` e `own-location.test.ts` falham se voltar;
  as regras estão em `specs/00-overview.md`.
- Toda rota declara `body`/`params`, `response` por status e `detail` com `summary`, `description` e
  `tags`. `tests/integration/api/documentation.test.ts` falha se faltar. Os textos dos grupos ficam em
  `config/system/swagger.config.ts`.
- Erro de API: status HTTP certo e `{ success: false, error }`.
- Tudo o que uma pessoa lê é em português, com acentos: mensagens da API, log, linha de comando e telas. O `README.md`
  fica em inglês. O que programas comparam não se traduz: códigos (`error: 'NOT_FOUND'`), nomes de campos, de comandos e de opções.
- Não escreva tipos à mão para o que o Eden Treaty infere nem use `any`.
- Server Action é endpoint público: confira login, permissão e entrada dentro dela.
- Em Live Component, só o que está em `publicActions` pode ser chamado e só `updatableFields` pode ser
  gravado pelo cliente. Sem `updatableFields`, o cliente não grava campo nenhum.
- Pedido que grava precisa do token CSRF (`GET /api/__csrf`), exceto com `Authorization: Bearer` e sem cookie.

## Este workspace

`tsconfig.json` aponta `@fluxstack/live*` e `@fluxstack/plugin-kit` para o código em
`../fluxstack-live/packages`. A exceção é o `vite.config.ts`: o próprio Vite o carrega e usa o que está
em `node_modules`. Mudou `packages/core/src/build`? Só vale no app depois de instalar o pacote novo.
