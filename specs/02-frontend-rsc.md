# 02 — Frontend & SSR/RSC

**Local:** `app/client/src/` + `vite.config.ts`
**Verdade central:** **RSC (React Server Components) é o modo de renderização PADRÃO.**

A confusão histórica (uma ADR dizia "Caminho A SSR clássico, RSC é experimento";
outra dizia "RSC virou padrão") está **resolvida pelo código**: RSC venceu. O
`vite.config.ts:17` liga RSC sempre que `RSC_ENABLED !== 'false'`, e
`app/server/index.ts:46-52` registra o `rscPlugin` (priority 860) antes do `vitePlugin`.
O "Caminho A" (AppShell + `renderToString`) foi **removido**.

---

## 1. Conhecimento

### 1.1 Pipeline RSC (3 ambientes)

`@vitejs/plugin-rsc` adiciona 3 ambientes ao Vite, com 3 entries:

| Entry       | Papel                                            | Arquivo                             |
| ----------- | ------------------------------------------------ | ----------------------------------- |
| **rsc**     | gera o RSC payload + SSR HTML; injeta CSRF       | `framework/entry.rsc.tsx:6-34`      |
| **ssr**     | converte o stream RSC em HTML + bootstrap script | `framework/entry.ssr.tsx`           |
| **browser** | hidrata, registra SPA nav, mantém WS keep-alive  | `framework/entry.browser.tsx:20-47` |

O payload RSC viaja **dentro do HTML** (`framework/payload.ts`): o navegador hidrata com o que
foi renderizado, sem um segundo pedido `.rsc`. Os scripts do payload só entram entre etapas do
React, nunca no meio de uma tag.

`render-route.tsx` descobre o resultado antes de enviar. Renderiza a parte fora de `<Suspense>`;
se falhar, renderiza de novo com a tela da barreira mais próxima (`Outcome`: 200, 404 ou 500 e o
nível em `segmentChain`), subindo até uma que funcione. Nas navegações `.rsc` o HTML é montado e
descartado, só para saber o status. `RscRoot.tsx` monta a navbar e aninha, por pasta,
layout > erro > loading > 404 > conteúdo.

### 1.2 Roteamento file-based — `framework/route-table.ts`, `routes.ts`

`routes.ts` só faz o `import.meta.glob`; a lógica pura está em `route-table.ts` (testada sem Vite).
`index.tsx → /`, `about.tsx → /about`, `[slug].tsx → /:slug`, `[...rest].tsx → /*`. Telas especiais:
`_layout`, `_loading`, `_error`, `_not-found`. Uso para o dev do app: `LLMD/reference/routing.md`.

`notFound()`/`redirect()` (`control-flow.ts`) são erros com `digest` conhecido, a única parte de um
erro que o React leva ao navegador em produção. Os que ocorrem depois do início do envio são
tratados no navegador por `boundaries.tsx`.

> ⚠️ **`App.tsx`/`main.tsx` (React Router) são LEGADO** — dead code quando RSC está
> ligado (o padrão). Um dev novo pode editar `App.tsx` esperando que funcione e não
> vê efeito. Ver "o que precisa mudar".

### 1.3 SPA navigation (sem reload) — `router.ts`, `navigation.ts`, `scroll.ts`

- `navigation.ts`: `navigate()`, `refresh()`, regras de URL. O roteador fica em `window.__rscRouter`.
- `router.ts`: só a navegação mais recente mexe na tela e no histórico; a URL muda quando a página
  aparece; falha no fetch vira carregamento normal; laço de redirect para em 20.
- `scroll.ts`: posição por entrada do histórico (`history.state.rscKey`), guardada em `sessionStorage`.
- `prefetch.ts`: páginas buscadas por `RscLink` antes do clique (30 s, 20 entradas, uso único). `refresh()` esvazia;
  resposta 5xx não é guardada.
- `.rsc` + `redirect()`: **204 com `x-rsc-redirect`** (o fetch seguiria um 307 sozinho e receberia HTML).
- Quais endereços são páginas: `core/utils/page-route.ts`, usado pelo servidor e pelo navegador.

### 1.4 Live Components no HTML inicial — `LivePage.tsx`, `LiveShell.tsx`

`Live.use()` renderiza no SSR com `defaultState` + `initialState`, hidrata igual e só depois
conecta. Uso e regras: `LLMD/reference/routing.md`; o que cada membro do proxy faz antes de
montar: `fluxstack-live/specs/04-client-react.md` 1.8.

**A "segunda cópia de React" não existe neste pipeline.** Ela era do SSR antigo, em que o Bun
renderizava direto e cada pacote resolvia o seu `react`. No RSC quem resolve é o Vite
(`dedupe` + `noExternal` do plugin-rsc para pacotes que dependem de React), tanto com o
monorepo ao lado quanto com os pacotes do npm. O que ainda obrigava o `ClientOnly` eram os
demos: nomes sorteados no render, diferentes no servidor e no navegador.

- `LivePage` é server component; `LiveShell` é a parte client (Provider, params,
  `LiveErrorBoundary` e `Suspense`). Erro de um demo no servidor fica no `Suspense`.
- `preload`: um componente client ainda não carregado suspende e o React mandaria o
  placeholder na frente. `LivePage` passa os componentes dos children como prop, e o Flight
  só entrega a `LiveShell` com o código deles pronto.
- `progressiveChunkSize: Infinity` (`entry.ssr.tsx`): sem isso, trecho pronto acima de ~12 KB
  sai escondido no fim do HTML e depende de JS.
- `KeepTyped`: texto digitado antes da hidratação vira um evento `input`, senão o React o apaga.
- Só o stub do componente (`componentName`, `defaultState`, `publicActions`) entra no SSR e no
  navegador; o `defaultState` é, portanto, público.

### 1.5 Keep-alive WebSocket — `entry.browser.tsx:37-47`

Um nó DOM oculto (`data-ws-keepalive`) monta o `LiveComponentsProvider` num **root
React dedicado**, **nunca tocado pela navegação** (a raiz do documento é separada).
→ **uma única conexão WS** sobrevive a todas as transições de página SPA.

### 1.6 CSRF via SSR (zero round-trip) — `framework/csrf.ts`, `entry.rsc.tsx:14-34`

O token CSRF é gerado **no SSR**, embutido como `<meta name="csrf-token">` no `<head>`
e setado como cookie `XSRF-TOKEN` (não-httpOnly). O client nasce com o token — sem o
`fetch('/api/__csrf')` extra. Padrão Rails/Laravel/Livewire.

### 1.7 Envio aos poucos e cache — `core/plugins/built-in/rsc/{serve,broadcast,revalidate}.ts`

- **Sem cópia guardada:** `producePage` lê o render num `PageBroadcast`. Cada visitante recebe os pedaços conforme
  saem, inclusive quem chega no meio; a página inteira vai para o cache no fim. Um render por chave.
- Se o render termina em até 10 ms, a página sai inteira, com ETag e `public`. Em envio sai `private, no-store`,
  porque ainda não se sabe se vai dar certo.
- **Desconexão:** o render continua até o fim; só aquele visitante sai da lista.
- **Tags e prazo dos dados** (`cached`) só ficam completos no fim do envio; é ali que o `compute` do registro os lê.
- **Falha:** `reportRenderError` marca o escopo, inclusive para erros que viraram tela de erro com status 200.
  A página não é guardada. Se o próprio stream cair, quem já recebia tem a conexão cortada (não dá para
  desfazer o que foi enviado) e o próximo visitante ganha um render novo.
- **Invalidação durante o envio:** quem já recebia termina de receber a versão velha; quem chega depois do `await`
  espera o render novo, que é o que fica guardado.

### 1.8 Eden Treaty + plugin client-hooks — `lib/eden-api.ts`, `lib/plugin-hooks.ts`

`eden-api.ts:34-78` cria o client tipado e executa hooks `onEdenInit`. O endpoint
`/api/__plugins/client-hooks` devolve **strings de JS** registradas por plugins do
server, cacheadas por page-load e executadas via `new Function()` — ver ponto de
falha 🔴 FP-1.

### 1.9 Cache por dado e por trecho — `core/plugins/built-in/rsc/{data,scope,serialize}.ts`

`cached(fn, { key, tags, revalidate })` (de `@server/cache`) e `cachedComponent` (de
`@server/cache/component`) guardam no mesmo driver das páginas. Uso: `LLMD/resources/page-cache.md`.

- **Fronteira dos grafos:** o entry RSC tem a própria cópia dos módulos, em dev e no build, mas
  roda no mesmo processo. O `pageCacheRegistry` e o `AsyncLocalStorage` ficam em `globalThis`
  (`processSingleton`), então servidor e render usam a mesma instância.
- **Dependência automática:** cada render roda num `CacheScope`; `cached` registra nele tags e prazo.
  A página guardada fica com a união das tags e o menor prazo. Erro no stream RSC (`onError` →
  `reportRenderError`) impede a página de ser guardada.
- **Validade:** a entrada guarda o início do cálculo; vale se nenhuma marca de tag (`rsc:tag:*`) ou
  de endereço (`rsc:path:*`) for posterior.

### 1.10 Páginas geradas no build — `core/build/prerender.ts`, `core/plugins/built-in/rsc/prerender.ts`

Depois do `vite build`, o `FluxStackBuilder` roda `core/build/prerender.ts` num processo próprio, que
importa o bundle RSC, pede os endereços (`prerenderPaths` do entry, a partir de `staticParams`) e grava
`app/client/dist/rsc/prerender/{manifest.json,<buildId>/N.html,N.rsc}`. Uso: `LLMD/resources/page-cache.md`.

- **Em produção** são uma camada atrás do driver (`createBuildStore`): só respondem se não houver cópia
  guardada nem marca de invalidação posterior ao build. Não ocupam memória nem Redis.
- **`buildId`** entra nas chaves de página e de dado, não nas marcas de invalidação: na troca de versão,
  uma invalidação vale para as duas. O que "não vence" sai do driver em 30 dias, para builds antigos não
  acumularem.
- **Hash dos plugin client-hooks:** no build os plugins não estão registrados; grava-se um marcador do
  mesmo tamanho, trocado pelo hash real ao servir.

### 1.11 Server Actions — `core/plugins/built-in/rsc/action-*.ts`, `framework/{run-action,call-action}`

Uso: `LLMD/resources/server-actions.md`. Caminho de um envio:

1. `rscPlugin.onRequest` reconhece a ação (`claimsAction`) e, no formulário sem JavaScript, marca `originVerified`:
   só o erro de CSRF do plugin é dispensado, porque o token não pode ir no HTML compartilhado. A troca é a
   conferência de `Origin` com `Host`, obrigatória para os dois tipos de envio.
2. `serveAction` (`action-gate.ts`): origem (403), formato (415), tamanho contado enquanto chega (413). Toda saída
   passa por `toPrivateResponse` (`no-store`).
3. `handleAction` (`run-action.tsx`, no entry RSC): decodifica, executa e renderiza a página com `renderRoute`.

| Envio      | Pedido                                                           | Resposta                                                                            |
| ---------- | ---------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| JavaScript | `POST /pagina.rsc`, id em `x-rsc-action`, corpo do `encodeReply` | flight `{ root, action }`; com `redirect()`, a página de destino e `x-rsc-location` |
| Formulário | `POST /pagina`, campos `$ACTION_*`                               | HTML com `formState`; com `redirect()`, 303                                         |

- **Contexto:** `actionRequest()` usa um `AsyncLocalStorage` que só existe durante a função. O render seguinte e o que
  o cache calcula (`outsideAction` em `revalidate.ts`) rodam fora dele.
- **Ordem no navegador:** `router.act()` tem fila de uma ação por vez. `visits` detecta navegação feita durante a ação: a
  página recebida é ignorada e a atual, buscada de novo. Durante uma ação a navegação sai da transição do React, que a
  prenderia até a ação terminar.
- **Cópias velhas:** a ação esvazia `prefetch.ts`, e os pedidos seguintes usam `cache: 'no-cache'`.
- **Chave:** `action-key.ts`. O manifesto das páginas do build guarda um resumo dela; se mudar, elas não são usadas.
- **Auth:** as instâncias ficam em `processSingleton('auth')`, porque o entry RSC tem cópia própria dos módulos.

---

## 2. Pontos de falha (confirmados)

### 🔴 FP-1 — Plugin client-hooks executam código arbitrário via `new Function()`  ✅ CORRIGIDO (2026-06-10)

Defesa em **duas camadas**, ambas testadas:

> **1. Integridade SRI-style (canal confiável):** o SSR embute
> `<meta name="plugin-hooks-hash" content="sha256-...">` com o hash dos hooks
> **legítimos**. O client busca os hooks por HTTP, **recomputa o hash** (Web Crypto) e
> **recusa executar** se não bater com o do SSR. Uma resposta HTTP adulterada não
> consegue forjar o hash embutido no HTML (que vem do canal SSR já confiável — mesmo
> padrão do CSRF-via-SSR). Sem SSR (SPA puro), cai no nível 2.
> **Detalhe de arquitetura:** o entry RSC roda num **ambiente Vite isolado** onde o
> singleton `pluginClientHooks` está vazio; por isso o hash é computado no **rscPlugin**
> (processo Elysia, onde os hooks estão registrados) e passado ao entry via header
> `x-plugin-hooks-hash`. Server (`crypto`) e client (Web Crypto) produzem o **mesmo**
> `sha256-<hex>` de `JSON.stringify(hooks)`.
> **2. Allowlist + type guard:** `sanitizeHooks()` só aceita hook names conhecidos
> (`onEdenInit`/`onLiveConnect`) com entradas string; `executeHook` recusa nomes fora dela.
>
> Arquivos: `framework/pluginHooksHash.ts` (server), `framework/RscRoot.tsx` (meta),
> `core/plugins/built-in/rsc/index.ts` (hash via header), `lib/plugin-hooks.ts`
> (`computeHooksHash` + verificação). **Testes:** `plugin-hooks-client.test.ts`
> (server↔client hash agreement, tampering muda o hash, allowlist) + **e2e validado**:
> `<meta>` do SSR == hash do endpoint `/api/__plugins/client-hooks`.
> **Evolução opcional:** trocar o hash por assinatura **Ed25519** (o plugin `crypto-auth`
> já tem a base) protege também sem SSR e contra server parcialmente comprometido.

`plugin-hooks.ts:74-79` faz `new Function(...keys, code); fn(...values)` com `code`
vindo de `/api/__plugins/client-hooks` (`:30`), **sem validação nem sandbox**, no
escopo global do client e com acesso a valores de contexto que podem conter dados
sensíveis (eden client, websocket, etc.). É um vetor de execução tipo-`eval`.
**Severidade:** 🔴 — se o endpoint puder ser influenciado (plugin comprometido,
MITM sem TLS, plugin npm malicioso), é RCE no browser do usuário.
**Fix:** restringir o contexto a um subconjunto seguro (sem tokens/API client);
assinar+verificar o código; ou substituir o mecanismo "código como string" por
hooks declarativos/registrados em build.

### 🟠 FP-2 — Dois sistemas de roteamento coexistem (RSC file-based + React Router)

`App.tsx`/`main.tsx` (React Router) e `framework/routes.ts` (file-based RSC) **ambos
existem**. Em modo RSC (padrão), o React Router é **dead code**. Devs podem editar
`App.tsx` à toa. **Fix:** remover `App.tsx`/`main.tsx` e documentar file-based como
padrão, **ou** prover flag explícita p/ modo SPA-React-Router.

### 🟠 FP-3 — Eden client não injeta o header CSRF automaticamente

`csrf.ts` gera o token (e o `<meta>`), mas `eden-api.ts` **não** lê o `<meta
name="csrf-token">` para adicionar `X-CSRF-Token` nas requests. Há um gap entre gerar
o token e assiná-lo. (O plugin csrf patcha `window.fetch`, mas convém o Eden também
fazer explicitamente.) **Fix:** interceptor no `createEdenClient()`.

### 🟡 FP-4 — `Live.use()` nos demos sem error boundary  ✅ CORRIGIDO (2026-12-27, `LiveShell`)

Falha de mount do componente derruba a página silenciosamente. **Fix:** envolver em
error boundary / fallback gracioso.

### 🟡 FP-5 — navegação antes do registro do roteador  ✅ CORRIGIDO (2026-12-27)

O roteador é criado antes da hidratação e guarda a navegação que terminar antes dela; sem ele, `navigate()` carrega
a página normalmente.

---

## 3. O que precisa mudar

| Prio | Item                                                                                                                    | Ref                                                                     |
| ---- | ----------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| ✅   | ~~**Fechar o vetor `new Function()`**~~                                                                                 | FP-1 — **CORRIGIDO**: integridade SRI-style (hash via SSR) + allowlist. |
| 🟠   | Consolidar roteamento (remover/realçar React Router como legado)                                                        | FP-2                                                                    |
| 🟠   | Injeção automática de header CSRF no Eden                                                                               | FP-3                                                                    |
| 🟠   | **Atualizar `LLMD/reference/routing.md`** — afirma "React Router v7" como sistema de rotas; o real é **file-based RSC** | doc                                                                     |
| ✅   | ~~Error boundaries em torno de `Live.use()`~~                                                                           | FP-4                                                                    |
| ✅   | ~~Coordenação robusta da SPA nav~~                                                                                      | FP-5                                                                    |

---

## 4. Ideias de melhoria

| Impacto | Ideia                                                                                                  |
| ------- | ------------------------------------------------------------------------------------------------------ |
| 🟡      | **Tipagem de params por rota** — passo de build gera `RouteParams` por rota → `useParams<T>()` tipado. |
| 🟡      | **Route change hooks** (`onBeforeNav`/`onAfterNav`) p/ plugins (analytics, auth, scroll).              |
| 🟡      | **Manifest de rotas em build** (JSON) p/ validação/tipos/analytics.                                    |
| ⚪      | **HOC `withLiveRecovery`** — envolve `Live.use()` com boundary + reconnect.                            |

---

## 5. Testes

Unidade: `tests/unit/app/framework/`, `tests/unit/core/rsc/` (`rsc-action-bundle` faz um build e procura código de servidor no pacote do navegador). E2E: `tests/e2e/rsc/`, no servidor `rsc` do Playwright, que é o app real com
`FLUXSTACK_PAGES_DIR=tests/fixtures/pages` (troca a pasta de páginas em dev e no build; precisa se chamar `pages`; ver `core/build/vite-plugins.ts`).

---

## 6. Arquivos-chave

`framework/entry.{rsc,ssr,browser}.tsx` · `framework/{RscRoot,RscNav,RscLink,LivePage,LiveShell,KeepTyped,ClientOnly}.tsx` ·
`framework/{routes,route-table,control-flow,navigation,router,prefetch,scroll,payload,csrf,call-action}.ts` · `framework/{render-route,run-action,boundaries,params}.tsx` · `lib/{eden-api,plugin-hooks}.ts` ·
`live/*.tsx` · `vite.config.ts` · `App.tsx`/`main.tsx` (legado).
