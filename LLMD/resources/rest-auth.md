# REST API Authentication

**Version:** 1.26.0 | **Updated:** 2026-02-14

## Quick Facts

- Dois guards disponíveis: **Session** (cookie) e **Token** (Bearer)
- Configuração via `AUTH_DEFAULT_GUARD` no `.env`
- Rate limiting automático no login (5 tentativas / 60s)
- Password hashing com bcrypt ou argon2id
- Provider in-memory por padrão: as contas somem quando o servidor reinicia. Para guardar contas e sessões: `initAuth({ provider, sessionStore })`, ver [Banco de dados](./database.md)
- Arquivos `.http` para teste em `rest-tests/`, só no repositório do framework

## Endpoints

| Método | Rota                 | Auth     | Descrição                                                                                |
| ------ | -------------------- | -------- | ---------------------------------------------------------------------------------------- |
| `POST` | `/api/auth/register` | Pública  | Criar conta e auto-login                                                                 |
| `POST` | `/api/auth/login`    | Pública  | Autenticar com email + password                                                          |
| `POST` | `/api/auth/password/forgot` | Pública | Manda o link para trocar a senha. Responde 200 exista a conta ou não                  |
| `POST` | `/api/auth/password/reset` | Pública | `{ token, password }`: troca a senha e encerra as sessões. 400 se o link não vale mais  |
| `POST` | `/api/auth/password/change` | Required | `{ current, password }`: troca a senha, mantém esta sessão e derruba as outras. 403 se a atual está errada |
| `POST` | `/api/auth/email/verify` | Pública  | `{ token }`: confirma o e-mail da conta, ou troca pelo novo: aí as outras sessões caem     |
| `POST` | `/api/auth/email/undo` | Pública    | `{ token }` do aviso ao endereço antigo: desfaz a troca e devolve `resetToken`           |
| `POST` | `/api/auth/email/verification` | Required | Manda o link que confirma o e-mail                                                 |
| `GET`  | `/api/auth/session`  | Pública  | `{ user: { name } }` de quem entrou pelo cookie, ou `{ user: null }`. Nunca responde 401 |
| `GET`  | `/api/auth/live-ticket` | Pública | Bilhete de uso único que leva o login à conexão Live; as páginas pedem sozinhas ([Live Auth](./live-auth.md)) |
| `GET`  | `/api/auth/me`       | Required | Retorna usuário autenticado                                                              |
| `POST` | `/api/auth/logout`   | Required | Encerrar sessão/revogar token                                                            |

Erros: `{ "success": false, "error": "InvalidCredentials", "message": "..." }`. Dados fora do schema respondem 422
com o campo: `{ "success": false, "error": "email: precisa ser um e-mail válido", "type": "validation", "property": "/email", "errors": [...] }`.

"Esqueci a senha", confirmação de e-mail, cadastro fechado e o primeiro administrador: [Contas](./account-emails.md).

### Token CSRF

`POST /login`, `/register` e `/logout` precisam do token CSRF, como todo pedido que grava. O cliente Eden
(`api`) já o envia. Fora dele, busque-o antes e mande cookie e header:

```bash
TOKEN=$(curl -s -c jar http://localhost:3000/api/__csrf | grep -o '[0-9a-f]\{64\}')
curl -b jar -c jar -H "X-CSRF-Token: $TOKEN" -H 'Content-Type: application/json' \
  -d '{"email":"john@example.com","password":"secret123"}' http://localhost:3000/api/auth/login
```

Pedido com `Authorization: Bearer ...` e **sem cookie** dispensa o token. Sem ele nem o token, a resposta é
400 com `code: "CSRF_TOKEN_MISSING"`.

## Guards

### Session Guard (padrão)

Armazena sessão no servidor e envia cookie httpOnly ao cliente.

```
Login → Servidor cria sessão → Cookie `fluxstack_session` → Browser envia automaticamente
```

**Configuração** (`.env`):

```bash
AUTH_DEFAULT_GUARD=session
SESSION_COOKIE=fluxstack_session
SESSION_LIFETIME=7200        # vence após 2 horas sem uso; usar o site recomeça a conta
SESSION_MAX_LIFETIME=604800  # vence 7 dias depois do login, mesmo em uso
SESSION_HTTP_ONLY=true
# SESSION_SECURE: true em produção e false em desenvolvimento, se não for definida
SESSION_SAME_SITE=lax
```

**Response do login** (sem campo token):

```json
{
  "success": true,
  "user": {
    "id": 1,
    "name": "John Doe",
    "email": "john@example.com",
    "createdAt": "2026-02-14T16:00:00.000Z"
  }
}
```

**Requests autenticados**: cookie enviado automaticamente pelo browser. Ele dura `SESSION_MAX_LIFETIME`; quem decide se a
sessão ainda vale é o servidor, e por isso o cookie não precisa ser regravado a cada uso.

**Trocar a senha** encerra as sessões da pessoa em todos os aparelhos, sem código no app: a sessão guarda uma marca da senha
com que foi aberta. Para a pessoa trocar a própria e continuar no site: `changeOwnPassword(atual, nova)`, de `@server/auth/action`
([Contas](./account-emails.md#trocar-a-senha-estando-logado)).

### Token Guard (Bearer)

Gera token aleatório de 32 bytes, armazena hash SHA256 no cache e retorna o token plain ao cliente.

```
Login → Token gerado → Response inclui token → Cliente envia Authorization: Bearer <token>
```

**Configuração** (`.env`):

```bash
AUTH_DEFAULT_GUARD=token
AUTH_TOKEN_TTL=86400          # 24 horas
```

**Response do login** (com campo token):

```json
{
  "success": true,
  "user": {
    "id": 1,
    "name": "John Doe",
    "email": "john@example.com",
    "createdAt": "2026-02-14T16:00:00.000Z"
  },
  "token": "a1b2c3d4e5f6..."
}
```

**Requests autenticados**:

```
Authorization: Bearer a1b2c3d4e5f6...
```

**Trocar a senha** também invalida os tokens de antes. Os criados antes da 1.25 não têm a marca da senha e valem até vencer; para
encerrá-los já, `revokeAllTokens(userId)`.

### Quando usar cada guard

| Guard   | Melhor para                                 |
| ------- | ------------------------------------------- |
| Session | SPAs web (same-origin), SSR                 |
| Token   | Mobile apps, CLIs, API clients, integrações |

## Fluxos

### Register + Auto-login

```bash
POST /api/auth/register
Content-Type: application/json

{
  "name": "John Doe",
  "email": "john@example.com",
  "password": "secret123"
}

# 201 Created
# Session guard: set-cookie header
# Token guard: o token vem em `token`, como no login
# 422    → email em uso ou dados inválidos
```

### Login

```bash
POST /api/auth/login
Content-Type: application/json

{
  "email": "john@example.com",
  "password": "secret123"
}

# 200 OK → user + token (se token guard)
# 401    → credenciais inválidas
# 429    → rate limit (Retry-After header)
```

### Me (Token Guard)

```bash
GET /api/auth/me
Authorization: Bearer <token>

# 200 OK → { success: true, user: {...} }
# 401    → não autenticado
```

### Logout (Token Guard)

```bash
POST /api/auth/logout
Authorization: Bearer <token>

# 200 OK → token revogado no cache
```

## Marca de login no navegador

Ao lado do cookie de sessão, httpOnly, vai o `fluxstack_login`, que o JavaScript lê: outro valor a cada entrada, apagado ao
sair. Não prova nada e o servidor nunca o lê. `onLoginChange(fn)` (`app/client/src/lib/login-cookie.ts`) avisa que alguém entrou ou
saiu, também em outra aba.

## Rate Limiting

Login é protegido automaticamente contra brute force:

| Config            | Default | Env Var                         |
| ----------------- | ------- | ------------------------------- |
| Max tentativas    | 5       | `AUTH_RATE_LIMIT_MAX_ATTEMPTS`  |
| Janela (segundos) | 60      | `AUTH_RATE_LIMIT_DECAY_SECONDS` |

Chave de throttle: `email|ip`, com o email sem diferenciar maiúsculas. Cada tentativa conta antes de a senha ser conferida,
então tentativas simultâneas também são limitadas; um login certo zera a contagem. Após exceder, retorna `429` com
`error: "TooManyAttempts"` e header `Retry-After`. As Server Actions de login usam o mesmo limite. Atrás de um proxy,
defina `TRUST_PROXY=true` para o IP ser o da pessoa, e não o do proxy (`TRUST_PROXY=2` com dois proxies seguidos).

Além desse, por endereço e conta, há dois mais lentos:

- **Por conta:** `AUTH_FAILED_LOGINS_PER_ACCOUNT` (100) erros por dia, somando todos os endereços. Ao passar, a conta só abre em navegador em que a pessoa já
  entrou nos últimos 90 dias (cookie `fluxstack_device`, `httpOnly`; não dá acesso a nada, só vale para aquela conta e deixa de valer se a senha ou o e-mail mudar). Assim um estranho que erra sem parar não tranca a dona. Num
  navegador novo, ela usa "Esqueci a senha": trocar a senha pelo link libera a conta e esse navegador. Com o guard `token` não há cookie, e vale o link.
- **Por endereço:** `AUTH_FAILED_LOGINS_PER_HOUR` (100) erros por hora, em qualquer conta: barra quem testa a mesma senha em muitas. Ao passar, dali só entra quem usa
  um navegador em que já entrou naquela conta; os outros recebem `429`, com a senha certa ou errada, exista a conta ou não.

Nos limites, um IPv6 vale pelo `/64`: é o que um assinante comum recebe inteiro.

**Atrás de um proxy sem `TRUST_PROXY`**, todo visitante chega com o IP dele, e e as cotas de login, cadastro e "esqueci a senha" que um gasta valem para todos. Em produção o
servidor avisa no log, uma vez, quando chega um `X-Forwarded-For` e a variável está desligada.

Cadastro: `AUTH_REGISTRATIONS_PER_HOUR` contas por hora de cada IP (padrão 20) e dez vezes isso em tentativas; depois,
o mesmo `429`. E-mail em uso conta só como tentativa. Sem `TRUST_PROXY` atrás de um proxy, o site inteiro divide a cota.

Nome, e-mail e senha têm até 80, 200 e 72 caracteres (`ACCOUNT_LIMITS` em `app/server/auth/accounts.ts`).

## Password Hashing

| Config          | Default | Env Var               |
| --------------- | ------- | --------------------- |
| Algoritmo       | bcrypt  | `AUTH_HASH_ALGORITHM` |
| Rounds (bcrypt) | 10      | `AUTH_BCRYPT_ROUNDS`  |

Opções: `bcrypt` ou `argon2id`.

Mudou um dos dois? Cada conta ganha o hash novo quando a pessoa entrar com a senha certa, com qualquer provider que tenha `updateAccount`. Nesse
primeiro login as outras sessões dela caem, como numa troca de senha. Subindo o custo do `bcrypt`, a senha errada numa conta que ainda não entrou leva o mesmo
tempo que um e-mail sem conta. Trocando de algoritmo, ou baixando o custo, os tempos ficam diferentes até cada pessoa entrar.

## Middleware

Três níveis de proteção disponíveis para rotas customizadas:

```typescript
import { Elysia } from 'elysia'
import { auth, guest, authOptional } from '@server/auth'

const app = new Elysia()

// Requer autenticação (401 se não autenticado)
app.use(auth()).get('/protected', ({ user }) => user.toJSON())

// Requer NÃO estar autenticado (409 se já logado)
app.use(guest()).post('/login', loginHandler)

// Auth opcional (não bloqueia, injeta user ou null)
app.use(authOptional()).get('/public', ({ user }) => ({ user }))
```

## Schemas TypeBox

As rotas definem schemas para validação e Swagger:

```typescript
import { t } from 'elysia'

// Body do register
const RegisterBodySchema = t.Object({
  name: t.String({ minLength: 1, maxLength: 80 }),
  email: t.String({ format: 'email', maxLength: 200 }),
  password: t.String({ minLength: 6, maxLength: 72 }),
})

// Body do login
const LoginBodySchema = t.Object({
  email: t.String({ format: 'email', maxLength: 200 }),
  password: t.String({ minLength: 1, maxLength: 72 }),
})

// Response do login (token guard)
const LoginResponseSchema = t.Object({
  success: t.Literal(true),
  user: t.Object({
    id: t.Union([t.String(), t.Number()]),
    name: t.Optional(t.String()),
    email: t.Optional(t.String()),
    createdAt: t.Optional(t.String()),
  }),
  token: t.Optional(t.String()),
})
```

## REST Test Files (só no repositório do FluxStack)

Arquivos `.http` prontos para testar com a extensão REST Client do VSCode. Não vão para os projetos criados: copie os que quiser.

| Arquivo                       | Guard            | Cobertura                           |
| ----------------------------- | ---------------- | ----------------------------------- |
| `rest-tests/auth.http`        | Session (cookie) | Register, Login, Me, Logout         |
| `rest-tests/auth-token.http`  | Token (Bearer)   | Register, Login, Me, Logout + erros |
| `rest-tests/users-token.http` | Token (Bearer)   | CRUD de usuários autenticado        |
| `rest-tests/rooms-token.http` | Token (Bearer)   | Mensagens e eventos em salas        |

### Uso rápido

1. Configure `AUTH_DEFAULT_GUARD=token` no `.env`
2. `bun run dev`
3. Abra `rest-tests/auth-token.http` no VSCode
4. Execute **Token CSRF** → **Register** → **Login** (captura token) → **Me** / **Logout**

> O token é capturado automaticamente via `@name login` e injetado com `{{login.response.body.token}}`.

## Configuração Completa

| Variável                        | Tipo    | Default             | Descrição                          |
| ------------------------------- | ------- | ------------------- | ---------------------------------- |
| `AUTH_DEFAULT_GUARD`            | enum    | `session`           | Guard padrão: `session` ou `token` |
| `AUTH_REGISTRATION`             | enum    | `open`              | `closed`: ninguém cria conta pelo site (403) |
| `AUTH_EMAILS_PER_HOUR`          | number  | `5`                 | Mensagens de cada tipo por hora para o mesmo endereço; um IP pede até dez vezes isso |
| `AUTH_HASH_ALGORITHM`           | enum    | `bcrypt`            | Hash: `bcrypt` ou `argon2id`       |
| `AUTH_BCRYPT_ROUNDS`            | number  | `10`                | Rounds do bcrypt                   |
| `AUTH_RATE_LIMIT_MAX_ATTEMPTS`  | number  | `5`                 | Max tentativas de login            |
| `AUTH_RATE_LIMIT_DECAY_SECONDS` | number  | `60`                | Janela do rate limit               |
| `AUTH_FAILED_LOGINS_PER_HOUR`   | number  | `100`               | Logins errados por hora de um IP até dali só entrar quem já usou o navegador naquela conta |
| `AUTH_FAILED_LOGINS_PER_ACCOUNT` | number | `100`               | Logins errados por dia numa conta até ela só abrir em navegador já usado |
| `AUTH_TOKEN_TTL`                | number  | `86400`             | TTL do token (segundos)            |
| `AUTH_MAX_SESSIONS_PER_USER`    | number  | `20`                | Sessões ou tokens abertos por usuário; ao passar, o mais antigo sai. `0` = sem teto |
| `AUTH_LIVE_CHECK_SECONDS`       | number  | `60`                | De quantos em quantos segundos o login das conexões Live abertas é conferido |
| `SESSION_COOKIE`                | string  | `fluxstack_session` | Nome do cookie                     |
| `SESSION_LIFETIME`              | number  | `7200`              | Segundos sem uso até a sessão vencer |
| `SESSION_MAX_LIFETIME`          | number  | `604800`            | Segundos do login até ela vencer, mesmo em uso |
| `SESSION_HTTP_ONLY`             | boolean | `true`              | Cookie httpOnly                    |
| `SESSION_SECURE`                | boolean | `true` em produção  | Cookie secure (HTTPS)              |
| `SESSION_SAME_SITE`             | enum    | `lax`               | SameSite policy                    |
| `SESSION_PATH`                  | string  | `/`                 | Path do cookie                     |
| `SESSION_DOMAIN`                | string  | vazio               | Domínio do cookie (vazio = atual)  |

## Arquivos de Referência

| Arquivo                                         | Conteúdo                                         |
| ----------------------------------------------- | ------------------------------------------------ |
| `app/server/routes/auth.routes.ts`              | Endpoints de autenticação                        |
| `app/server/auth/accounts.ts`                   | Entrar e criar conta (rotas e Server Actions)    |
| `app/server/auth/action.ts`                     | Login dentro de Server Actions                   |
| `app/server/auth/accountEmails.ts`              | "Esqueci a senha" e confirmação de e-mail         |
| `app/server/auth/mail.ts`                       | Por onde o e-mail sai e o que ele diz            |
| `app/server/auth/middleware.ts`                 | Middleware `auth()`, `guest()`, `authOptional()` |
| `app/server/auth/guards/SessionGuard.ts`        | Lógica do session guard                          |
| `app/server/auth/guards/TokenGuard.ts`          | Lógica do token guard                            |
| `app/server/auth/AuthManager.ts`                | Factory de guards e providers                    |
| `app/server/auth/providers/InMemoryProvider.ts` | Provider in-memory                               |
| `app/server/auth/RateLimiter.ts`                | Rate limiting de login                           |
| `@core/config/system/auth.config.ts`             | Schema de configuração auth                      |
| `@core/config/system/session.config.ts`          | Schema de configuração session                   |

## Critical Rules

**ALWAYS:**

- Usar `AUTH_DEFAULT_GUARD=token` para APIs stateless
- Com o token guard, enviar `Authorization: Bearer <token>` em todos os requests autenticados
- Tratar `401` e `429` no frontend
- Armazenar token com segurança no cliente (httpOnly cookie ou secure storage)

**NEVER:**

- Expor token em URLs (query params)
- Armazenar token em localStorage sem necessidade (preferir httpOnly cookie)
- Ignorar rate limiting responses (`429`)
- Enviar passwords sem HTTPS em produção

## Related

- [Live Auth](./live-auth.md) - Autenticação para Live Components (WebSocket)
- [Routes with Eden Treaty](./routes-eden.md) - Criação de rotas type-safe
- [Environment Variables](../config/environment-vars.md) - Referência de variáveis
- [Troubleshooting](../reference/troubleshooting.md) - Problemas comuns
