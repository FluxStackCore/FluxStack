/**
 * FluxStack Auth Routes
 *
 * Endpoints de autenticação:
 * - POST /api/auth/register — Registrar novo usuário
 * - POST /api/auth/login    — Login (email + password)
 * - POST /api/auth/logout   — Logout (destroi sessão)
 * - GET  /api/auth/me       — Retorna usuário autenticado
 * - GET  /api/auth/session  — Quem está logado neste navegador, ou null
 * - GET  /api/auth/live-ticket — Bilhete que leva o login à conexão Live
 */

import { Elysia, t } from 'elysia'
import { auth, buildRequestContext, getAuthManager, SessionGuard } from '@server/auth'
import type { Guard } from '@server/auth'
import { classifyAuthError } from '@server/auth/errors'
import { reportError } from '@core/server/monitoring'
import { ACCOUNT_LIMITS, attemptLogin, registerUser } from '@server/auth/accounts'
import { ACTION_GUARD } from '@server/auth/action'
import { issueLiveTicket } from '@server/auth/live'

// ===== Schemas TypeBox (para validação + Swagger) =====

const Email = t.String({ format: 'email', maxLength: ACCOUNT_LIMITS.email, description: 'E-mail' })

const RegisterBodySchema = t.Object({
  name: t.String({ minLength: 1, maxLength: ACCOUNT_LIMITS.name, description: 'Nome' }),
  email: Email,
  password: t.String({ minLength: 6, maxLength: ACCOUNT_LIMITS.password, description: 'Senha, de 6 a 72 caracteres' }),
})

const LoginBodySchema = t.Object({
  email: Email,
  password: t.String({ minLength: 1, maxLength: ACCOUNT_LIMITS.password, description: 'Senha' }),
})

const AuthUserResponseSchema = t.Object({
  success: t.Literal(true),
  user: t.Object({
    id: t.Union([t.String(), t.Number()]),
    name: t.Optional(t.String()),
    email: t.Optional(t.String()),
    createdAt: t.Optional(t.String()),
  }),
})

const AuthErrorResponseSchema = t.Object({
  success: t.Literal(false),
  error: t.String(),
  message: t.Optional(t.String()),
})

const LoginResponseSchema = t.Object({
  success: t.Literal(true),
  user: t.Object({
    id: t.Union([t.String(), t.Number()]),
    name: t.Optional(t.String()),
    email: t.Optional(t.String()),
    createdAt: t.Optional(t.String()),
  }),
  token: t.Optional(t.String({ description: 'Só com o guard `token`: envie em `Authorization: Bearer`' })),
})

/** O token recém-criado, se o login foi pelo guard `token`. Só pode ser lido uma vez. */
function issuedToken(guard: Guard): { token?: string } {
  if (!('getLastGeneratedToken' in guard)) return {}
  const token = (guard as Guard & { getLastGeneratedToken(): string | null }).getLastGeneratedToken()
  return token ? { token } : {}
}

/** O que responder. Falha do servidor (banco fora do ar) vai para o log e o `onError`: a resposta não diz o motivo. */
function failure(error: unknown) {
  const classified = classifyAuthError(error)
  if (classified.status >= 500) reportError(error, { source: 'route' })
  return classified
}

// ===== Routes =====

export const authRoutes = new Elysia({
  prefix: '/auth',
  tags: ['Auth'],
})

  // ───── Register ─────
  .post(
    '/register',
    async (ctx) => {
      const { body, set } = ctx

      try {
        // Já entra na conta criada
        const account = await registerUser(
          { name: body.name, email: body.email, password: body.password },
          buildRequestContext(ctx),
        )
        if (!account.ok && account.retryAfter !== undefined) {
          set.status = 429
          set.headers['Retry-After'] = String(account.retryAfter)
          return {
            success: false as const,
            error: 'TooManyAttempts',
            message: `Too many sign-ups from this address. Try again in ${account.retryAfter} seconds.`,
          }
        }
        if (!account.ok) {
          set.status = 422
          return { success: false as const, error: 'ValidationError', message: 'Email already in use' }
        }

        set.status = 201
        return {
          success: true as const,
          user: account.user.toJSON(),
          ...issuedToken(account.guard),
        }
      } catch (error: unknown) {
        const classified = failure(error)
        set.status = classified.status as 422 | 500
        return {
          success: false as const,
          error: classified.error,
          message: classified.message,
        }
      }
    },
    {
      body: RegisterBodySchema,
      response: {
        201: LoginResponseSchema,
        422: AuthErrorResponseSchema,
        429: AuthErrorResponseSchema,
        500: AuthErrorResponseSchema,
      },
      detail: {
        summary: 'Criar conta',
        description:
          'Cria a conta e já entra nela, como em `/login`: grava o cookie ou devolve `token`. Responde 422 se o e-mail está em uso ou se os dados são inválidos, e 429 depois de muitas contas criadas ou tentativas do mesmo endereço.',
      },
    },
  )

  // ───── Login ─────
  .post(
    '/login',
    async (ctx) => {
      const { body, set } = ctx

      try {
        const login = await attemptLogin(body, buildRequestContext(ctx))

        if (!login.ok && login.retryAfter !== undefined) {
          set.status = 429
          set.headers['Retry-After'] = String(login.retryAfter)
          return {
            success: false as const,
            error: 'TooManyAttempts',
            message: `Too many login attempts. Try again in ${login.retryAfter} seconds.`,
          }
        }
        if (!login.ok) {
          set.status = 401
          return {
            success: false as const,
            error: 'InvalidCredentials',
            message: 'Invalid email or password.',
          }
        }
        const { user, guard } = login

        return { success: true as const, user: user.toJSON(), ...issuedToken(guard) }
      } catch (error: unknown) {
        const classified = failure(error)
        set.status = classified.status as 500
        return {
          success: false as const,
          error: classified.error,
          message: classified.message,
        }
      }
    },
    {
      body: LoginBodySchema,
      response: {
        200: LoginResponseSchema,
        401: AuthErrorResponseSchema,
        429: AuthErrorResponseSchema,
        500: AuthErrorResponseSchema,
      },
      detail: {
        summary: 'Entrar',
        description:
          'Entra com e-mail e senha. Com o guard `session`, grava o cookie de sessão; com o `token`, devolve `token`. Depois de muitas tentativas erradas, responde 429.',
      },
    },
  )

  // ───── Sessão do navegador ─────
  .get(
    '/session',
    async (ctx) => {
      ctx.set.headers['Cache-Control'] = 'private, no-store'
      const user = await getAuthManager().freshGuard(ACTION_GUARD, buildRequestContext(ctx)).user()
      return { user: user ? { name: user.toJSON().name ?? 'Sem nome' } : null }
    },
    {
      response: t.Object({ user: t.Nullable(t.Object({ name: t.String() })) }),
      detail: {
        summary: 'Quem está neste navegador',
        description:
          'O nome de quem entrou pelo cookie de sessão, ou `null`. Nunca responde 401. As páginas ficam em cache e são iguais para todos, por isso perguntam aqui.',
      },
    },
  )

  // ───── Login na conexão Live ─────
  .get(
    '/live-ticket',
    async (ctx) => {
      ctx.set.headers['Cache-Control'] = 'private, no-store'
      const guard = getAuthManager().freshGuard(ACTION_GUARD, buildRequestContext(ctx))
      const sessionId = guard instanceof SessionGuard ? await guard.sessionId() : null
      return { ticket: sessionId && (await issueLiveTicket(sessionId)) }
    },
    {
      response: t.Object({ ticket: t.Nullable(t.String()) }),
      detail: {
        summary: 'Bilhete da conexão Live',
        description:
          'Bilhete de uso único, válido por 30 segundos, que leva o login do cookie à conexão dos Live Components. `null` se ninguém entrou. As páginas pedem sozinhas.',
      },
    },
  )

  // ───── Logout ─────
  .use(auth())
  .post(
    '/logout',
    async (ctx) => {
      const guard = ctx.auth

      try {
        if (guard) {
          await guard.logout()
        }

        return {
          success: true as const,
          message: 'Logged out successfully.',
        }
      } catch (error: unknown) {
        const classified = failure(error)
        ctx.set.status = classified.status as 500
        return {
          success: false as const,
          error: classified.error,
          message: classified.message,
        }
      }
    },
    {
      response: {
        200: t.Object({
          success: t.Literal(true),
          message: t.String(),
        }),
        401: AuthErrorResponseSchema,
        500: AuthErrorResponseSchema,
      },
      detail: {
        summary: 'Sair',
        description: 'Encerra a sessão e apaga o cookie, ou invalida o token enviado.',
        security: [{ sessao: [] }, { bearer: [] }],
      },
    },
  )

  // ───── Me (current user) ─────
  .get(
    '/me',
    async (ctx) => {
      const user = ctx.user

      return {
        success: true as const,
        user: user.toJSON(),
      }
    },
    {
      response: {
        200: AuthUserResponseSchema,
        401: AuthErrorResponseSchema,
      },
      detail: {
        summary: 'Meus dados',
        description: 'Os dados de quem está logado.',
        security: [{ sessao: [] }, { bearer: [] }],
      },
    },
  )
