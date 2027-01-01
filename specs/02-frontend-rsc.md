# 02 — Frontend & SSR/RSC

**Local:** `app/client/src/` + `vite.config.ts`
**Verdade central:** **RSC (React Server Components) é o modo de renderização PADRÃO.**

O `vite.config.ts` liga o RSC sempre que `RSC_ENABLED !== 'false'`, e `app/server/index.ts` registra o
`rscPlugin` (priority 860) antes do `vitePlugin` (800). Conferido em 2026-12-27 (v1.23.0).

---

## 1. Conhecimento

### 1.1 Pipeline RSC (3 ambientes)

`@vitejs/plugin-rsc` adiciona 3 ambientes ao Vite, com 3 entries:

| Entry       | Papel                                            | Arquivo                       |
| ----------- | ------------------------------------------------ | ----------------------------- |
| **rsc**     | gera o RSC payload + SSR HTML; roda as actions   | `framework/entry.rsc.tsx`     |
| **ssr**     | converte o stream RSC em HTML + bootstrap script | `framework/entry.ssr.tsx`     |
| **browser** | hidrata, navega, mantém a conexão Live           | `framework/entry.browser.tsx` |

O payload RSC viaja **dentro do HTML** (`framework/payload.ts`): o navegador hidrata com o que
foi renderizado, sem um segundo pedido `.rsc`. Os scripts do payload só entram entre etapas do
React, nunca no meio de uma tag.

`render-route.tsx` descobre o resultado antes de enviar. Renderiza a parte fora de `<Suspense>`;
se falhar, renderiza de novo com a tela da barreira mais próxima (`Outcome`: 200, 404 ou 500 e o
nível em `segmentChain`), subindo até uma que funcione. Nas navegações `.rsc` o HTML é montado e
descartado, só para saber o status. `RscRoot.tsx` monta o documento e aninha, por pasta,
layout > erro > loading > 404 > conteúdo.

### 1.2 Roteamento file-based — `framework/route-table.ts`, `routes.ts`

`routes.ts` faz o `import.meta.glob` e carrega cada página por si (`loadPages`): um arquivo por página no build, com o CSS dela, e a que
falha vira uma tela que lança o erro, anotada em `brokenPages`. O CSS vem de um `PageStyles` que o `pageStylesPlugin` (`core/build/vite-plugins.ts`) acrescenta a cada página do servidor; o plugin de RSC só cuida de componente com nome, e `export default () => ...` sairia sem estilo. Não use `?vite-rsc-css-export` no lugar: ele embrulha também arquivos `'use client'`, e um `_error.tsx` deixa de ser reconhecido. O `await loadPages()` fica no `entry.rsc.tsx`, e não no topo de `routes.ts`:
uma página pode importar algo de `routes.ts`, e pela regra do ESM os dois esperariam um pelo outro para sempre (o Bun tolera, o Node sai com
o código 13). Todas as páginas são importadas ao ligar, porque o menu e o cache leem os exports delas. A lógica pura está em
`route-table.ts` (testada sem Vite).
`index.tsx → /`, `about.tsx → /about`, `[slug].tsx → /:slug`, `[...rest].tsx → /*`. Pasta `(nome)` é um grupo:
tem telas próprias e não entra no endereço (`core/utils/page-files.ts`, que também recusa duas páginas no mesmo endereço; o build confere
antes de tudo). Telas especiais:
`_layout`, `_loading`, `_error`, `_not-found`. Uso para o dev do app: `LLMD/reference/routing.md`.
O cabeçalho é do projeto (`pages/_layout.tsx`); atributos de `<html>` e `<body>` vêm do `export const document` dele.

`metadata.tsx` junta a `metadata` dos `_layout.tsx` (guardada em `Segment.head`) com a da página. Num 404 ou erro lê só ícones, manifest
e cor, e nem isso se a leitura falhar, porque pode ser ela a causa.

`notFound()`/`redirect()` (`control-flow.ts`) são erros com `digest` conhecido, a única parte de um
erro que o React leva ao navegador em produção. Os que ocorrem depois do início do envio são
tratados no navegador por `boundaries.tsx`.

**Modo SPA:** com `RSC_ENABLED=false`, `App.tsx`/`main.tsx` (React Router) assumem e `pages/` deixa de gerar rotas.
`create --mode spa` cria projetos assim. Com o RSC ligado, os dois arquivos não são usados.

### 1.2.1 Bibliotecas de tela no dev — `core/dev/client-packages.ts`

O `@vitejs/plugin-rsc` manda ao navegador, arquivo por arquivo, o `'use client'` de dentro de um pacote que a página usa; a tela client
recebe o pacote montado pelo Vite. São duas cópias, e o contexto de uma não chega à outra. Aqui o arquivo é buscado pelo nome público,
no pacote montado: `<Button>` da página vira `export { Button } from '@mantine/core'`. O nome sai do que o servidor avaliou (o `$$id` das
referências do React), e não de adivinhação. Export sem nome público só vem se for desenhado (`React.lazy`); arquivo sem nenhum entra na
montagem do Vite, com uma recarga. Só no dev: no build há uma cópia só.

Ao ligar, entram na primeira montagem as telas do projeto (arquivos `'use client'`) e os pacotes de tela que as páginas importam
(usam React e têm `'use client'` em algum arquivo). `optimizeDeps.exclude` no `vite.config.ts` deixa um pacote de fora de tudo isto.

### 1.3 SPA navigation (sem reload) — `router.ts`, `navigation.ts`, `scroll.ts`

- `navigation.ts`: `navigate()`, `refresh()`, regras de URL. O roteador fica em `window.__rscRouter`.
- `router.ts`: só a navegação mais recente mexe na tela e no histórico; a URL muda quando a página
  aparece; falha no fetch vira carregamento normal; laço de redirect para em 20.
- `address.tsx`: `usePathname()` e `useParams()` vêm de um contexto do `RscRoot`, junto com a página; a busca vem do `Screen`
  (`entry.browser`), porque a página nova é desenhada antes de a barra de endereços mudar. `useNavigating()` e `useLinkStatus()` leem
  `router.opening()`, que guarda o pedido (link e endereço) até o fim, também num `redirect()`.
- `scroll.ts`: posição por entrada do histórico (`history.state.rscKey`), guardada em `sessionStorage`.
- `prefetch.ts`: páginas buscadas por `RscLink` antes do clique (30 s, 20 entradas, uso único). `refresh()` esvazia;
  resposta 5xx não é guardada.
- `version.ts`: toda resposta `.rsc` de produção leva `x-rsc-build`, o arquivo de entrada do JavaScript do build. O nome dele muda
  com qualquer código do navegador. Diferente do da aba: carregamento normal, uma vez por endereço e troca de versão (`sessionStorage`),
  para não haver laço com CDN antiga ou builds misturados. O header é posto depois do cache de página.
- `notice.ts`: aviso fora do React para o formulário sem resposta ou de outro build. A ação fica pendente, então o texto não se perde.
- `.rsc` + `redirect()`: **204 com `x-rsc-redirect`** (o fetch seguiria um 307 sozinho e receberia HTML).
- Quais endereços são páginas: `core/utils/page-route.ts`, usado pelo servidor e pelo navegador. `canonicalPath` dá a escrita única
  (chaves de cache, rotas, `revalidatePath`); `undisguisedPath` redireciona `/%61dmin`, que nunca casa com uma rota.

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

### 1.5 Conexão Live — `LiveConnection.tsx`

Na primeira página com Live, um nó DOM oculto (`data-live-keepalive`) monta o `LiveComponentsProvider` num **root
React dedicado**, **nunca tocado pela navegação** (a raiz do documento é separada). Antes disso nada é baixado nem aberto.
→ **uma única conexão** (SSE, WebSocket ou HTTP; `liveTransport.ts`) sobrevive a todas as transições de página SPA.

### 1.6 CSRF — `core/utils/csrf-cookie.ts`, `core/plugins/built-in/rsc/serve.ts`

Quem abre uma página sem um token válido no cookie `XSRF-TOKEN` (não-httpOnly) o recebe na resposta. `csrf-cookie.ts`
decide nome, `Secure`, `SameSite` e assinatura; `serve.ts` acrescenta o cookie a páginas e ações, nunca ao que vai para o cache. O token **não** vai no HTML,
que é compartilhado. No navegador, quem o manda é o `fetch` (seção 1.8).

### 1.7 Envio aos poucos e cache — `core/plugins/built-in/rsc/{serve,broadcast,revalidate}.ts`

- **Sem cópia guardada:** `producePage` lê o render num `PageBroadcast`. Cada visitante recebe os pedaços conforme
  saem, inclusive quem chega no meio; a página inteira vai para o cache no fim. Um render por chave.
- Se o render termina em até 10 ms, a página sai inteira, com ETag e `public`. Em envio sai `private, no-store`,
  porque ainda não se sabe se vai dar certo.
- **Página montada só para quem pediu** (`serveDynamic`): `takeReady` (`core/server/http/ready-body.ts`) junta o que já está
  pronto, sem esperar. Se é a página toda, até 64 KB, ela sai de uma vez, com `Content-Length`, e é compactada de uma vez;
  senão sai aos pedaços. Compactar e enviar aos pedaços uma página que já terminou custava 0,3 a 0,5 ms a mais por visita.
- **Desconexão:** o render continua até o fim; só aquele visitante sai da lista.
- **Tags e prazo dos dados** (`cached`) só ficam completos no fim do envio; é ali que o `compute` do registro os lê.
- **Falha:** `reportRenderError` marca o escopo, inclusive para erros que viraram tela de erro com status 200.
  A página não é guardada. Se o próprio stream cair, quem já recebia tem a conexão cortada (não dá para
  desfazer o que foi enviado) e o próximo visitante ganha um render novo.
- **Quem usa a cópia:** `isRequestCacheable` deixa de fora sessão, `Authorization` e query, exceto na página que declara
  `cache = {...}` (o entry exporta `isShared`). O render que vai para o cache recebe o pedido sem cookie, `Authorization`
  e query (`anonymous`, em `serve.ts`). `tests/integration/rsc/page-leak.test.ts` prova com carga, num servidor de produção.
- **Prazo vencido:** a página é gravada com `prazo + RSC_CACHE_SWR` e leva `staleAt`. Vencida, `read()` a devolve e agenda
  a remontagem; sai com `s-maxage=1, stale-while-revalidate=0`.
- **Primeira visita:** a cópia guardada que só ganhou o cookie CSRF, para um anônimo, sai `private, no-cache` (volta pelo
  cache de voltar e avançar do Chrome). Com sessão ou `Authorization`, e em tudo que é montado na hora, `private, no-store`.
- **`Set-Cookie` e `public`:** `serve.ts` cuida do cookie CSRF; `keepCookiePrivate` (`core/server/http/cookie-cache.ts`),
  chamado por fora de tudo em `core/framework/server.ts`, cobre o cookie que outro código pôs na resposta.
- **Invalidação durante o envio:** quem já recebia termina de receber a versão velha; quem chega depois do `await`
  espera o render novo, que é o que fica guardado.

### 1.8 Token CSRF, Eden Treaty e código de plugins — `core/client/csrf-fetch.ts`, `lib/eden-api.ts`, `lib/plugin-hooks.ts`

`csrf-fetch.ts` é o primeiro import de `entry.browser.tsx` e de `main.tsx` (e do Eden, para um `main.tsx` antigo). Troca o
`window.fetch`: `POST`, `PUT`, `PATCH` e `DELETE` para este site levam o cookie no header `X-CSRF-Token`. Sem o cookie (primeira
gravação do SPA, cookie apagado, `CSRF_COOKIE_NAME` mudado), pede um a `/api/__csrf` antes e descobre o nome do cookie pelo valor.
Com `CSRF_HEADER_NAME` mudado, `core/framework/server.ts` passa o valor de `X-CSRF-Token` para o nome que o plugin confere. A página
do Swagger recebe a mesma função em `/swagger/start.js`. O plugin csrf-protection ainda registra o código em texto dele, para versões
anteriores; `plugin-client-hooks.ts` o ignora.

Os hooks em texto são obsoletos: continuam na 1.26 para plugins de terceiros, com aviso ao ligar.

`eden-api.ts` cria o client tipado e executa hooks `onEdenInit`. O endpoint
`/api/__plugins/client-hooks` devolve **strings de JS** registradas por plugins do
server, cacheadas por page-load e executadas via `new Function()`. Duas defesas:

1. **Integridade:** o HTML traz `<meta name="plugin-hooks-hash" content="sha256-...">`; o client recalcula o hash
   do que recebeu e **recusa executar** se não bater. O hash é calculado no `rscPlugin` (o entry RSC roda num ambiente
   isolado, onde o registro de hooks está vazio). Sem HTML do servidor (SPA), só a segunda defesa vale.
2. **Allowlist:** `sanitizeHooks()` só aceita `onEdenInit` e `onLiveConnect`, com entradas string.

### 1.8.1 Página por pessoa — `cache = false`

`renderRoute` (`render-route.tsx`) é a única porta para a requisição: só a rota com `cache === false` roda dentro do `Visitor`
(`action-context.ts`), e qualquer outra roda em `outsideAction`, mesmo depois de uma ação. `currentUser()` usa
`currentRequest()`, que serve às duas; `actionRequest()` e `pageRequest()` recusam o contexto uma da outra.

- O entry exporta `isPersonal`, e o `servePage` nem consulta o cache: sem leitura, gravação, render dividido ou remontagem.
- O payload leva a marca do login de quem pediu (`payload.login`, do cookie `fluxstack_login`). O roteador busca a página de novo se
  ela difere da atual: ao mudar o login, ao mostrar uma página que vinha a caminho e ao ligar, quando alguém saiu entre o HTML
  e o JavaScript. Uma vez por navegação, para não haver laço.

### 1.8.1b Parte pessoal — `framework/personal.tsx`

Uso: `LLMD/resources/page-cache.md`. `personal(nome, Componente)` registra o componente pelo nome e devolve um server
component que, no render da página (fora do `Visitor`), só anota `{ id, name, props }` no `CacheScope` (`scope.parts`) e
devolve `<PersonalPart id fallback>` (client). `id` = nome + hash das props; `props` vai como texto JSON. Dentro do
`Visitor` (`cache = false`, ou outra parte) ele devolve o componente no lugar. Num escopo de dado (`scope.data`, posto por
`PageCacheRegistry.data`) ele lança.

- A lista vai com a página: `CachedPage.parts`, `PageBroadcast.parts` e o `manifest.json` do build.
- Quem monta é `renderParts(request, parts, embed)` (`render-route.tsx`, exportado pelo entry), dentro de
  `pageVisitor(request)` e de um `CacheScope` próprio: um payload RSC `{ login, parts: { [id]: elemento } }`. `login` é a
  marca do login de quem pediu: o roteador pede as partes de novo, uma vez, se ela não for a deste navegador, e
  `PersonalPart` não mostra parte de outro login (login trocado em outra aba entre o HTML e o JavaScript).
- `servePage` (`core/plugins/built-in/rsc/serve.ts`, regra 8) só o usa em dois lugares, os dois `private, no-store`:
  `servePersonal`, que põe o payload em `<script>(self.__rscParts||=[]).push(...)</script>` antes de `</body></html>`,
  e `serveParts`, que responde ao pedido `/<página>.parts.rsc` com o header `x-rsc-parts` (`onlyParts`). A lista das
  partes vem da cópia guardada (ou de um render sem ninguém), nunca do pedido.
- No navegador, o roteador guarda um pedido de partes por tela (`parts()`), refeito quando `view()` muda: página
  mostrada, login, gravação pelo `api` do Eden (`renewParts`). Na tela do HTML (`view === 0`) lê `__rscParts`; depois, busca.
  `PersonalPart` mostra o `fallback` enquanto não há parte ou quando o login mudou desde o pedido, e põe a parte numa
  `PartBoundary`. Parte que a resposta não trouxe (página de uma cópia que o servidor já trocou): `missingPart()` busca
  a página de novo, uma vez por navegação.

### 1.8.2 Vários idiomas — `core/utils/page-language.ts`, `framework/{i18n,translate,LanguageLink}`

Uso: `LLMD/resources/i18n.md`. `routes.ts` procura `messages/index.ts` com `import.meta.glob`: sem o arquivo, `i18n.tsx` e o
JavaScript de `LanguageLink` não entram no pacote.

- `resolvePage` separa o idioma do endereço antes da tabela de rotas, que não o conhece. `ResolvedPage.pathname` é sem idioma
  (trocar de idioma mantém layouts e o que foi digitado); `addressOf(page)` é o completo. A chave do cache é o endereço completo.
- A lista de idiomas fica em `processSingleton`: `revalidatePath` e o sitemap a leem fora do entry RSC.
- `onPage(page, run)` põe a página num `AsyncLocalStorage`, no render, nas ações e em `staticParams`. `outsideAction` o limpa: o
  que `cached()` calcula é dividido entre idiomas, e ali `getT()` lança em vez de guardar o texto do primeiro que pediu.
- `preferredHome` só roda para `/`, antes do cache. `Sec-Fetch-Site: same-origin` não é desviado: sem JavaScript, o link para o
  idioma padrão não grava o cookie.

### 1.9 Cache por dado e por trecho — `core/plugins/built-in/rsc/{data,scope,serialize}.ts`

`cached(fn, { key, tags, revalidate })` (de `@server/cache`) e `cachedComponent` (de
`@server/cache/component`) guardam no mesmo driver das páginas. Uso: `LLMD/resources/page-cache.md`.

- **Fronteira dos grafos:** o entry RSC tem a própria cópia dos módulos, em dev e no build, mas
  roda no mesmo processo. O `pageCacheRegistry` e o `AsyncLocalStorage` ficam em `globalThis`
  (`processSingleton`), então servidor e render usam a mesma instância.
- **Dependência automática:** cada render roda num `CacheScope`; `cached` registra nele tags e prazo.
  A página guardada fica com a união das tags e o menor prazo. Erro no stream RSC (`onError` →
  `reportRenderError`) impede a página de ser guardada.
- **Ouvintes:** `onRevalidate(tags, fn)` registra no `pageCacheRegistry`; `invalidateTag` marca quem ouve a tag e uma
  janela de 50 ms os chama fora de qualquer pedido (`outsideRequests` + `outsideAction`), um de cada vez por ouvinte.
- **Validade:** a entrada guarda o início do cálculo; vale se nenhuma marca de tag (`rsc:tag:*`) ou
  de endereço (`rsc:path:*`) for posterior.

### 1.10 Páginas geradas no build — `core/build/prerender.ts`, `core/plugins/built-in/rsc/prerender.ts`

Depois do `vite build` (rodado pelo Bun, `bun x --bun vite build`, também onde há Node: `viteBuildCommand` em
`core/build/bundler.ts`), o `FluxStackBuilder` roda `core/build/prerender.ts` num processo próprio, que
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
- **Com um `proxy` no projeto**, o `redirect()` de uma ação não traz a página de destino junto (`requestRules`): ela é pedida, para
  passar pela regra.

### 1.12 Links tipados — `core/build/route-types.ts`, `core/utils/href.ts`

Uso: `LLMD/reference/routing.md`. O arquivo gerado preenche a interface global `FluxStackPages`; `Href` a lê e, vazia, é `string`. Por
isso projeto sem o arquivo não muda. O `tsconfig.json` precisa citar `.fluxstack/*.d.ts`: `**/*` não entra em pasta com ponto. O `dev`
vigia `pages/` no processo da CLI, que não religa. O gerador de projetos escreve `"fluxstack": { "typedLinks": true }` no `package.json`, que
é o padrão de `TYPED_LINKS` (`core/config/project.ts`); o `upgrade` de uma versão anterior à 1.26, não. Neste repositório fica desligado: as páginas de `tests/fixtures` têm outros endereços.

### 1.13 Regras de pedido — `core/server/proxy.ts`

Uso: `LLMD/resources/request-rules.md`. Plugin que o projeto registra (`defineProxy`), com `onBeforeRoute` e prioridade 10000.

- **`path`** sai de `rulePath()`, com `splitLanguage` e `pagePath`, as funções do roteador (`route-table.ts`). `isPageAddress()`
  carrega as páginas antes, porque a lista de idiomas vem delas. Em `/api/uploads` e `/api/static`, é o caminho do arquivo.
- **Resultado:** redirect ou resposta sai dali mesmo; `next()` fica em `scope.rule`, e `applyRule`
  (`core/server/http/rule-headers.ts`) o põe na resposta pronta, por fora de tudo.
- **`personal`:** a regra roda com o visitante atrás de um getter (`watchVisitor`). Se ela o leu, a resposta que não é `private` nem `no-store` vira `private, no-cache` (`no-store`, sem header).
- Erro na regra é 500, e não "segue": os hooks de plugin engolem erros, então quem trata é o próprio plugin.
- O GET interno que responde a um HEAD não roda a regra de novo.

---

## 2. Pontos em aberto

Nenhum conhecido. A execução de código de plugin no navegador (1.8) depende do HTML do servidor para conferir a
integridade: no modo SPA resta só a allowlist.

---

## 3. Ideias de melhoria

| Impacto | Ideia                                                                                                  |
| ------- | ------------------------------------------------------------------------------------------------------ |
| 🟡      | **Tipagem de params por rota** — passo de build gera `RouteParams` por rota → `useParams<T>()` tipado. |
| 🟡      | **Route change hooks** (`onBeforeNav`/`onAfterNav`) p/ plugins (analytics, auth, scroll).              |
| 🟡      | **Manifest de rotas em build** (JSON) p/ validação/tipos/analytics.                                    |
| ⚪      | **HOC `withLiveRecovery`** — envolve `Live.use()` com boundary + reconnect.                            |

---

## 4. Testes

Unidade: `tests/unit/app/framework/`, `tests/unit/core/rsc/` (`rsc-action-bundle` faz um build e procura código de servidor no pacote do navegador). E2E: `tests/e2e/rsc/`, no servidor `rsc` do Playwright, que é o app real com
`FLUXSTACK_PAGES_DIR=tests/fixtures/pages` (troca a pasta de páginas em dev e no build; precisa se chamar `pages`; ver `core/build/vite-plugins.ts`).

---

## 5. Arquivos-chave

`framework/entry.{rsc,ssr,browser}.tsx` · `framework/{RscRoot,RscLink,LivePage,LiveShell,KeepTyped,ClientOnly}.tsx` ·
`framework/{routes,route-table,control-flow,navigation,router,version,notice,prefetch,scroll,payload,call-action}.ts` · `framework/{render-route,run-action,boundaries,params}.tsx` · `lib/{eden-api,plugin-hooks}.ts` ·
`live/*.tsx` · `vite.config.ts` · `App.tsx`/`main.tsx` (modo SPA).
