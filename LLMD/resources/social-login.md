# Entrar com Google e GitHub

O framework não traz este login pronto. Este guia o liga às contas que você já tem, com a biblioteca
[`openid-client`](https://github.com/panva/openid-client) cuidando do protocolo (`state`, PKCE, troca do código, `id_token`). No fim a pessoa entra
pela mesma sessão do login com senha: `currentUser()`, as rotas e o `$auth` dos Live Components funcionam sem mudar nada, com contas na memória ou
em `--db sqlite`.

Testado com `openid-client` 6.9.1 e provedores de mentira; confira com os de verdade antes de publicar.

## 1. Os provedores

| Provedor | Onde criar | Endereço de volta (callback) |
| --- | --- | --- |
| Google | [Google Cloud Console](https://console.cloud.google.com/apis/credentials), "ID do cliente OAuth", tipo "Aplicativo da Web" | `https://meusite.com/api/auth/social/google/callback` |
| GitHub | [Developer settings](https://github.com/settings/developers), "OAuth Apps" | `https://meusite.com/api/auth/social/github/callback` |

Para desenvolver, cadastre também `http://localhost:3000/...` (no GitHub, num segundo aplicativo). Em produção, defina `APP_URL`: é dele que sai o endereço
de volta.

```bash
bun add openid-client
```

```bash
# .env
AUTH_GOOGLE_CLIENT_ID=...
AUTH_GOOGLE_CLIENT_SECRET=...
AUTH_GITHUB_CLIENT_ID=...
AUTH_GITHUB_CLIENT_SECRET=...
```

## 2. Os arquivos

```ts
// config/social.config.ts
import { config, defineConfig } from '@core/config/define'

export const socialConfig = defineConfig({
  googleId: config.string('AUTH_GOOGLE_CLIENT_ID', ''),
  googleSecret: config.string('AUTH_GOOGLE_CLIENT_SECRET', ''),
  githubId: config.string('AUTH_GITHUB_CLIENT_ID', ''),
  githubSecret: config.string('AUTH_GITHUB_CLIENT_SECRET', ''),
})
```

```ts
// app/server/auth/social.ts
// Entrar com Google e GitHub. O protocolo é do openid-client; aqui ficam os provedores e a ligação com as contas.
import { authConfig } from '@config/system/auth.config'
import { socialConfig } from '@config/social.config'
import * as oauth from 'openid-client'
import { accountsProvider, normalizeEmail } from './accounts'
import type { Authenticatable } from './contracts'
import { accountChanged } from './live'

/** Só chega aqui um e-mail que o provedor garante ser da pessoa. */
interface Profile {
  name: string
  email: string
}

interface SocialProvider {
  id: string
  scope: string
  connect: () => Promise<oauth.Configuration>
  profile: (tokens: Awaited<ReturnType<typeof oauth.authorizationCodeGrant>>) => Promise<Profile | null>
}

const github = async <T>(path: string, token: string): Promise<T> => {
  const response = await fetch(`https://api.github.com${path}`, {
    headers: { authorization: `Bearer ${token}`, 'user-agent': 'meu-site' },
  })
  if (!response.ok) throw new Error(`GitHub ${path} respondeu ${response.status}`)
  return response.json() as Promise<T>
}

export const socialProviders: Record<string, SocialProvider> = {
  google: {
    id: socialConfig.googleId,
    scope: 'openid email profile',
    connect: () =>
      oauth.discovery(new URL('https://accounts.google.com'), socialConfig.googleId, socialConfig.googleSecret),
    profile: async (tokens) => {
      const claims = tokens.claims()
      if (claims?.email_verified !== true) return null
      const email = String(claims.email)
      return { email, name: String(claims.name ?? email.split('@')[0]) }
    },
  },
  github: {
    id: socialConfig.githubId,
    scope: 'read:user user:email',
    connect: async () =>
      new oauth.Configuration(
        {
          issuer: 'https://github.com/login/oauth',
          authorization_endpoint: 'https://github.com/login/oauth/authorize',
          token_endpoint: 'https://github.com/login/oauth/access_token',
        },
        socialConfig.githubId,
        socialConfig.githubSecret,
      ),
    // O /user só traz o e-mail público, sem dizer se foi verificado.
    profile: async ({ access_token }) => {
      const emails = await github<{ email: string; primary: boolean; verified: boolean }[]>(
        '/user/emails',
        access_token,
      )
      const main = emails.find(({ primary, verified }) => primary && verified)
      if (!main) return null
      const { name, login } = await github<{ name: string | null; login: string }>('/user', access_token)
      return { email: main.email, name: name ?? login }
    },
  },
}

const randomPassword = () => `${crypto.randomUUID()}${crypto.randomUUID()}`.slice(0, 72)

/** A conta desse e-mail, criada se preciso. Null: o cadastro está fechado. */
export async function accountFor(profile: Profile): Promise<Authenticatable | null> {
  const accounts = accountsProvider()
  const email = normalizeEmail(profile.email)
  let user = await accounts.retrieveByCredentials({ email })
  if (!user) {
    if (authConfig.accounts.registration === 'closed') return null
    // Ninguém sabe esta senha. Para ter uma: "Esqueci a senha".
    user = await accounts.createUser({ name: profile.name.slice(0, 80), email, password: randomPassword() })
  }
  if (user.isEmailVerified?.()) return user
  // Quem criou esta conta nunca provou que o e-mail é dele: pode ser um estranho à espera do dono. A senha dele deixa de
  // valer, e as sessões abertas com ela também.
  if (!(await accounts.updateAccount?.(user, { password: randomPassword(), emailVerified: true }))) return null
  await accountChanged(user.getAuthId())
  return accounts.retrieveById(user.getAuthId())
}
```

```ts
// app/server/routes/social.routes.ts
import { reportError } from '@core/server/monitoring'
import { buildRequestContext, getAuthManager } from '@server/auth'
import { siteAddress } from '@server/auth/siteAddress'
import { accountFor, socialProviders } from '@server/auth/social'
import { Elysia, NotFoundError, t } from 'elysia'
import * as oauth from 'openid-client'

const COOKIE = 'social_login'
const params = t.Object({ provider: t.String() })

function configured(name: string) {
  const provider = Object.hasOwn(socialProviders, name) ? socialProviders[name] : undefined
  if (!provider?.id) throw new NotFoundError()
  return provider
}
const callback = (name: string) => `${siteAddress()}/api/auth/social/${name}/callback`

export const socialRoutes = new Elysia({ prefix: '/auth/social', detail: { hide: true } })
  .get(
    '/:provider',
    async (ctx) => {
      const { provider: name } = ctx.params
      const provider = configured(name)
      const [state, verifier] = [oauth.randomState(), oauth.randomPKCECodeVerifier()]
      // `lax`: com `strict`, o navegador não o manda na volta do provedor.
      const options = { httpOnly: true, sameSite: 'lax', maxAge: 600, path: '/' } as const
      const secure = siteAddress().startsWith('https:')
      buildRequestContext(ctx).setCookie(COOKIE, `${name}.${state}.${verifier}`, { ...options, secure })
      const url = oauth.buildAuthorizationUrl(await provider.connect(), {
        redirect_uri: callback(name),
        scope: provider.scope,
        state,
        code_challenge: await oauth.calculatePKCECodeChallenge(verifier),
        code_challenge_method: 'S256',
      })
      return ctx.redirect(url.href)
    },
    { params },
  )
  .get(
    '/:provider/callback',
    async (ctx) => {
      const { provider: name } = ctx.params
      const provider = configured(name)
      const context = buildRequestContext(ctx)
      const [startedBy, state = '', verifier = ''] = context.cookie[COOKIE]?.value.split('.') ?? []
      context.setCookie(COOKIE, '', { maxAge: 0, path: '/' })
      if (startedBy !== name || !state) return ctx.redirect('/entrar?social=falhou')
      try {
        // O endereço é o do site, e não o que o pedido diz ser.
        const url = new URL(callback(name) + new URL(ctx.request.url).search)
        const tokens = await oauth.authorizationCodeGrant(await provider.connect(), url, {
          expectedState: state,
          pkceCodeVerifier: verifier,
        })
        const profile = await provider.profile(tokens)
        const user = profile && (await accountFor(profile))
        if (!user) return ctx.redirect('/entrar?social=recusado')
        await getAuthManager().freshGuard('session', context).login(user)
        return ctx.redirect('/conta')
      } catch (error) {
        reportError(error, { source: 'route', name: 'social' })
        return ctx.redirect('/entrar?social=falhou')
      }
    },
    { params },
  )
```

Registre em `app/server/routes/index.ts`, ao lado das outras: `.use(socialRoutes)`.

## 3. Os botões

Em `pages/entrar/LoginForm.tsx`. É um `<a>` comum, e não `RscLink`: o destino sai do site.

```tsx
<a href="/api/auth/social/google">Entrar com Google</a>
<a href="/api/auth/social/github">Entrar com GitHub</a>
```

Se não der certo, a pessoa volta para `/entrar?social=falhou` ou `?social=recusado` (e-mail não verificado, ou cadastro fechado). Mostre o recado com
`useSearchParams()`, de `framework/address`.

## O que não tirar

- **O e-mail precisa ser verificado pelo provedor.** Sem isso, qualquer um entra na conta de outra pessoa criando um perfil com o e-mail dela.
- **Conta local com e-mail não confirmado perde a senha** quando o dono entra pelo provedor. Alguém pode tê-la criado antes, com o e-mail da vítima, à espera dela.
- **O cookie do `state` é `Lax`.** Com `Strict`, ele não volta do provedor, e o login falha sempre.
- **O endereço de volta sai de `APP_URL`**, e não do pedido.

## Como fica a conta

- A ligação é pelo e-mail: Google e GitHub com o mesmo e-mail são a mesma conta. Quem troca o e-mail no provedor chega como outra pessoa.
- Quem entrou assim não tem senha. Para criar uma (e para trocar o e-mail em `/conta`, que pede a senha), use
  ["Esqueci a senha"](./account-emails.md).
- `AUTH_REGISTRATION=closed` vale aqui também: só entra quem já tem conta.
