# 01 — Backend (Elysia, Auth, Cache, Live, Rooms, Routes)

**Local:** `app/server/`
**Conferido em:** 2026-12-31 (v1.26.0)
**Cobre:** rotas REST, sistema de auth (Laravel-inspired), cache, Live Components da app, typed rooms.

---

## 1. Conhecimento

### 1.1 Rotas REST — `app/server/routes/`

| Método             | Rota                                          | Notas                                                             |
| ------------------ | --------------------------------------------- | ----------------------------------------------------------------- |
| GET                | `/api` · `/api/health` · `/api/ready`         | início; processo vivo; pronto para visitas (503 se não)           |
| GET · POST         | `/api/users`                                  | listar; criar (201; 409 e-mail em uso); requer login              |
| GET · PUT · DELETE | `/api/users/:id`                              | buscar, alterar, remover (400 id inválido, 404); requer login     |
| POST               | `/api/auth/register`                          | registrar + login (201; 422 e-mail em uso; 429, 20/h por IP)      |
| POST               | `/api/auth/login`                             | **5 tentativas/60 s** por e-mail+IP (429 com `Retry-After`)       |
| POST               | `/api/auth/password/forgot` · `/password/reset` | "esqueci a senha"; 200 exista a conta ou não, 400 link gasto   |
| POST               | `/api/auth/password/change`                   | requer login; mantém a sessão, derruba as outras; 403 senha errada |
| POST               | `/api/auth/email/verification` · `/email/verify` | pedir (logado) e confirmar o e-mail                          |
| POST               | `/api/auth/logout`                            | requer login                                                      |
| GET                | `/api/auth/live-ticket`                       | bilhete do login na conexão Live, ou `null`                       |
| GET                | `/api/auth/me` · `/api/auth/session`          | usuário (401 sem login); `{ user: { name } \| null }` para a tela |
| POST               | `/api/rooms/:roomId/messages` · `.../emit`    | falar com salas de fora (webhook, bot)                            |
| GET                | `/api/rooms/stats` · `/api/live/stats`        | salas e componentes ativos                                        |
| GET                | `/api/metrics` · `/api/jobs`                  | Prometheus; fila e tarefas que falharam                           |
| POST               | `/api/jobs/:id/retry`                         | manda de novo uma que falhou                                      |
| GET                | `/api/__csrf`                                 | token CSRF                                                        |

- `/api/rooms/*` e `/api/live/stats` são abertas em desenvolvimento. Em produção exigem
  `Authorization: Bearer <LIVE_API_TOKEN>`; sem a variável, respondem 403. `/api/metrics` e `/api/jobs*`: o mesmo, com
  `MONITORING_TOKEN` (`core/server/http/service-token.ts`).
- As rotas do app respondem erro com `{ success: false, error }`; entrada fora do schema é 422 com `property` e `errors`
  (`core/framework/validation-error.ts`). O resto sai no mesmo formato, com `message`:
  `FluxStackError`, 404, JSON malformado, recusa de plugin e o 500.
- Resposta em pedaços que falha no meio: o erro vai para o `onError` e a conexão cai (`core/server/http/stream-guard.ts`); o Elysia
  sozinho a encerraria como completa.
- `/api/ready` roda as conferências de `ready.check()` (`core/server/ready.ts`, fachada em `app/server/ready.ts`), em paralelo e com
  prazo. O desligamento a faz responder 503 (`core/framework/process-lifecycle.ts`). O `HEALTHCHECK` dos dois `Dockerfile` a usa.
- Pedido que grava precisa do token CSRF, exceto com `Authorization: Bearer` e sem cookie (`isUnforgeable` em
  `core/framework/server.ts`).
- `SECURITY_CSP`: a política entra na resposta pronta, só em `text/html`, depois da regra do projeto (`core/server/http/csp.ts`).
- Toda rota declara `response` por status e `detail`; `tests/integration/api/documentation.test.ts` confere. Os
  textos dos grupos ficam em `config/system/swagger.config.ts`, do projeto, e chegam ao plugin por opção:
  `.use(swaggerPlugin.with({ intro, tags, securitySchemes }))` em `app/server/index.ts`. Sem a opção, a documentação
  sai só com o que as rotas declaram.

### 1.2 Auth (Laravel-inspired) — `app/server/auth/`

- **`initAuth({ provider, sessionStore })`** — contas e sessões; sem eles, na memória. `sessionStore` é um `CacheDriver` e serve
  também a tokens e ao RateLimiter. `app/server/db/` é a versão em SQLite, que o gerador só copia com `--db sqlite`; as tabelas vêm de
  `app/server/db/migrations/*.sql`, aplicados ao abrir o banco por `core/server/db/migrate.ts` (uma transação e um registro por arquivo).
  `app/server/db/postgres/` é a mesma coisa no Postgres, com o cliente SQL do Bun: com `--db postgres` o gerador a põe no lugar de
  `app/server/db/`. As duas cumprem `UserProvider`, `CacheDriver` e `JobStore` e passam pelas mesmas verificações
  (`tests/fixtures/db-contract.ts`): mudou uma, mude a outra.
- **`AuthManager`** — factory de guards/providers com cache (até 100; sai o mais antigo). `guard(name?)`, `freshGuard(name?, ctx?)`, `extend(driver, factory)`.
- **`SessionGuard`** (`guards/SessionGuard.ts`) — sessão via cookie
  (httpOnly/secure/sameSite); **regenera session no login** (anti-fixation); cache por request.
- **`TokenGuard`** (`guards/TokenGuard.ts`) — Bearer token; gera 256-bit,
  **armazena só o SHA256** no cache com TTL; multi-token por usuário. O token em texto é lido uma vez
  (`getLastGeneratedToken()` devolve e apaga).
- **`SessionManager`** — abstração sobre `CacheDriver` (`SESSION_LIFETIME` 7200 s sem uso, `SESSION_MAX_LIFETIME` 7 dias do login,
  httpOnly, `SESSION_SAME_SITE` **'lax'**). O cookie dura o máximo e o prazo é conferido no storage; renovar só grava depois de
  10% do prazo. `sessionUser()` (em `SessionGuard.ts`) recusa a sessão cuja marca da senha mudou.
  `create/read/renew/regenerate/destroy/endAll`; `regenerate()` destrói a antiga;
  `assignTo(userId, id)` liga ao usuário e encerra as mais antigas além de `AUTH_MAX_SESSIONS_PER_USER` (20).
- **`RateLimiter`** — brute-force via cache: `hit`, `tooManyAttempts`,
  `availableIn`, `clear`. Login usa max 5 / decay 60s por conta e endereço; mais 100/dia por conta e 100/h por endereço, de que
  escapa o navegador conhecido naquela conta (`auth/knownDevice.ts`, preso à marca da senha e do e-mail). O endereço nas chaves é `limitAddress(ip)` (IPv6 pelo /64).
- **`middleware.ts`** — `auth()`, `guest()`, `authOptional()` (401/409). O IP é o do socket;
  `x-forwarded-for`/`x-real-ip` só contam com `TRUST_PROXY=true` (`core/utils/client-ip.ts`).
- **`DevAuthProvider`** — provider de **desenvolvimento** com tokens hardcoded
  (`admin-token`/`user-token`/`mod-token`). Nunca é registrado com `NODE_ENV=production`. A demonstração `/auth` só os
  oferece no build de desenvolvimento; no de produção mostra o login do site.
- **`InMemoryProvider`** — provider demo de usuários. `toJSON()` devolve só id, nome, e-mail e data; usuário
  inexistente gasta o mesmo tempo de hash (`Hash.checkNothing`).
- **`auth/live.ts`** — `SessionLiveAuth`: o login do site nos Live Components. `GET /api/auth/live-ticket` troca a sessão por um
  bilhete de uso único (30 s), que o cliente manda no `AUTH` (`framework/LiveConnection.tsx`). `SessionManager.onEnd` e
  `accountChanged(userId)` chamam `liveServer.refreshAuth()`; o que não avisa (sessão vencida) é visto a cada
  `AUTH_LIVE_CHECK_SECONDS`. Conta sem `getPermissions()` recebe as permissões do papel (`ROLE_PERMISSIONS`). Escolhido em vez de ler o cookie ao abrir a conexão: não depende de conferir a origem do WebSocket
  atrás de cada proxy, e trocar de conta não exige reconectar.
- **`auth/accountEmails.ts`** — "esqueci a senha" e confirmação de e-mail. Um link é `{ kind, userId, email, from, mark }` no `sessionStore`, na chave
  `reset:<sha256 do código>` ou `verify:<...>`. `redeem()` apaga antes de usar, confere e-mail e marca da senha do pedido e grava com
  `UserProvider.updateAccount()`, que só muda a conta se ela ainda é a que foi lida. O código nasce dentro da tarefa `account-email`, no envio:
  não passa pela fila, e a resposta não depende de a conta existir. `mail.ts` (do projeto) tem o `mailer`, os textos e as páginas;
  `siteAddress.ts`, o `APP_URL` e o que falta para enviar. Guia: `LLMD/resources/account-emails.md`.
- **`auth/emailUndo.ts`** — desfazer a troca de e-mail. O link `undo:<sha256>` guarda `{ userId, email, changedAt }` e não depende da senha nem do e-mail de agora;
  `undone:<userId>` lista os intervalos já desfeitos, que anulam as trocas de dentro deles; `reserved-email:<e-mail>` segura o endereço antigo por 7 dias. Os dois só existem se ele estava confirmado.
- **`auth/checkCredentials.ts`** — o passo comum de `attempt()` nos dois guards: tempo igual com e sem conta e hash regravado no login certo.
- **`auth/passwordMark.ts`** — `accountMark()` (senha e e-mail) vai na sessão e no token; as marcas de antes da 1.26, só da senha, ainda valem.
- **`auth/ownPassword.ts`** — `checkPassword()` (5/min por conta) e `changeOwnPassword(guard, atual, nova)`: grava com `updateAccount()`, refaz o login no mesmo
  guard (id ou token novo), chama `accountChanged()` e manda o aviso (`notifyPasswordChanged()`).
- **`auth/action.ts`** — `login`, `register`, `currentUser`, `actionGuard` para Server Actions, sempre com sessão.

### 1.3 Cache — `app/server/cache/`

`CacheManager` (factory `driver()`, extensível via `extend()`) e três drivers: `MemoryDriver` (padrão; até
10.000 entradas e `CACHE_MAX_BYTES`, sai a usada há mais tempo; `LruMap`), `FileDriver` e `HybridDriver` (memória na frente do disco; `maxEntries` põe teto no disco, saindo a gravada há mais tempo). Interface em
`contracts.ts`; um driver próprio (Redis etc.) implementa a mesma. Em memória, as sessões e tokens (até 100.000)
e o RateLimiter têm cada um o seu espaço; com outro driver, dividem o dele. Usado também, via `setRscCacheDriver`, pelo cache de páginas e de `cached()` (`02` 1.9).

### 1.4 Live Components da app (8) — `app/server/live/`

Registrados em `.fluxstack/live-components.ts` (gerado ao ligar o dev e no build, na raiz do projeto; ver `03` 1.5):

| Componente          | Destaque                                                                         |
| ------------------- | -------------------------------------------------------------------------------- |
| `LiveCounter`       | room events `counter:updated`, `presence:changed`; cleanup no `onDestroy()`      |
| `LiveLocalCounter`  | sem room; demonstra proxy reativo (`this.count++`)                               |
| `LiveSharedCounter` | usa `CounterRoom` tipada + presença                                              |
| `LiveForm`          | `validate()/reset()/submit()`, `$field` binding                                  |
| `LiveRoomChat`      | multi-sala via `ChatRoom` + `DirectoryRoom` (senha + cleanup)                    |
| `LiveProtectedChat` | **auth required** + permissão por action (`chat.admin`), `ProtectedChatRoom`     |
| `LiveAdminPanel`    | `static auth = { roles:['admin'] }` + `actionAuth` (`users.delete`), audit trail |
| `LivePingPong`      | latência via `PingRoom` com codec msgpack binário                                |

### 1.5 Typed Rooms (5) — `app/server/live/rooms/`

- `CounterRoom` — increment/decrement/reset + `onlineCount`.
- `ChatRoom` — **senha hasheada (SHA256+salt)**, auth no `onJoin`, limite 100 membros, eventos, presença (`static presence`: quem está e quem está digitando).
- `DirectoryRoom` — registry de salas custom (`addRoom`/`removeRoom`).
- `PingRoom` — usado pelo LivePingPong.
- `ProtectedChatRoom` — mensagens e presença do LiveProtectedChat.

Sala nova: basta criar o arquivo em `rooms/`. O dev e o build geram `.fluxstack/live-rooms.ts`
com todas (`core/build/live-rooms-file.ts`); não há lista para manter.

Padrão `$room`: `this.$room(ChatRoom, roomId).join()`; `room.on(event, cb)` retorna
unsubscribe; `room.emit(event, data)`. Unsubs guardados em maps e limpos no `onDestroy()`.

### 1.6 Eden Treaty (type-safe REST)

`app.ts` exporta o tipo da app; `lib/eden-api.ts` infere tudo.

```ts
const { data, error } = await api.users.post({ name, email })
if (error) return error.status // corpo do erro em error.value; `data` é null
data.user
```

### 1.7 Segundo plano e acompanhamento — `core/server/{after.ts,jobs/,monitoring/}`

- **Escopo do pedido** (`core/utils/request-scope.ts`): `AsyncLocalStorage` aberto por `app.wrap` em volta de cada pedido, que cobre também
  páginas, recusas e erros. Guarda id, início, padrão da rota e a fila do `after()`. Páginas e Server Actions rodam noutra cópia dos
  módulos, então o que é compartilhado fica em `processSingleton`. Cada action de Live Component tem o seu (`wrapAction` do LiveServer).
- **`after()`**: roda quando a resposta fica pronta; em página enviada aos poucos, `untilSent()` espera o fim do envio.
- **Fila** (`jobs/runner.ts`): `JobStore` na memória ou `app/server/db/jobs.ts`. `run_at` é a hora de rodar e, enquanto roda, até quando
  vale a entrega (30 s, renovada a cada 10): queda = entrega vencida. `attempts` faz de número da entrega: quem a perdeu não mexe mais nela.
  O servidor dorme até o próximo `run_at`, no máximo 60 s.
- **Métricas** (`monitoring/metrics.ts`): na memória, por padrão de rota. Página: `pagePattern` do entry RSC.
- **`reportError()`**: log, contagem e os `onError()`. Usado por rotas, páginas, actions, `after`, tarefas e erros soltos do processo.

Guias: `LLMD/resources/background-jobs.md` e `monitoring.md`.

---

## 2. Pontos em aberto

| Prio | Item                                                                               |
| ---- | ---------------------------------------------------------------------------------- |
| ⚪   | O cache de guards do `AuthManager` descarta o primeiro inserido, não o menos usado |

Escolhas conhecidas: cookie de sessão com `sameSite=lax` (mude com `SESSION_SAME_SITE`; o token CSRF cobre os
pedidos que gravam) e, sem `sessionStore`, sessões em memória, perdidas ao reiniciar e não compartilhadas entre instâncias.

---

## 3. Ideias de melhoria

| Impacto | Ideia                                                                                               |
| ------- | --------------------------------------------------------------------------------------------------- |
| 🟠      | **Middleware de validação precoce** — Content-Type, payload máx, padrões de ataque antes das rotas. |
| 🟠      | **Audit logging** no AuthManager/guards (login/logout/falhas com ts/IP/userId).                     |
| 🟡      | **Token rotation** no `TokenGuard` (após N requests/tempo T).                                       |
| 🟡      | **OAuth2/OIDC guard** via `guard.extend()` (Google/GitHub) — exemplo.                               |
| ⚪      | **WebAuthn/FIDO2** guard (passwordless).                                                            |

---

## 4. Arquivos-chave

`server/index.ts` · `server/app.ts` · `routes/{index,auth,users,room}.routes.ts` ·
`auth/{AuthManager,RateLimiter,DevAuthProvider,HashManager,middleware,action,index}.ts` ·
`auth/guards/{SessionGuard,TokenGuard}.ts` · `auth/providers/InMemoryProvider.ts` ·
`auth/sessions/SessionManager.ts` · `cache/{CacheManager,MemoryDriver,FileDriver,HybridDriver,RscPageCache,contracts}.ts` ·
`controllers/users.controller.ts` · `live/*.ts` · `live/rooms/*.ts`.
