/**
 * FluxStack Auth Routes
 *
 * Endpoints de autenticação:
 * - POST /api/auth/register — Registrar novo usuário
 * - POST /api/auth/login    — Login (email + password)
 * - POST /api/auth/logout   — Logout (destroi sessão)
 * - POST /api/auth/password/forgot — "Esqueci a senha": manda o link
 * - POST /api/auth/password/reset  — Troca a senha com o código do link
 * - POST /api/auth/password/change — Troca a senha de quem está logado
 * - POST /api/auth/email/verification — Manda o link que confirma o e-mail
 * - POST /api/auth/email/verify    — Confirma o e-mail com o código do link
 * - POST /api/auth/email/undo      — Volta o e-mail de antes da troca
 * - GET  /api/auth/me       — Retorna usuário autenticado
 * - GET  /api/auth/session  — Quem está logado neste navegador, ou null
 * - GET  /api/auth/live-ticket — Bilhete que leva o login à conexão Live
 */

import { Elysia, t, type Context } from 'elysia'
import { auth, buildRequestContext, getAuthManager, SessionGuard } from '@server/auth'
import type { Guard } from '@server/auth'
import { classifyAuthError } from '@server/auth/errors'
import { reportError } from '@core/server/monitoring'
import { ACCOUNT_LIMITS, attemptLogin, registerUser } from '@server/auth/accounts'
import {
  requestEmailVerification,
  requestPasswordReset,
  resetPassword,
  undoEmailChange,
  verifyEmail,
  type EmailRequest,
} from '@server/auth/accountEmails'
import { changeOwnPassword } from '@server/auth/ownPassword'
import { ACTION_GUARD } from '@server/auth/action'
import { issueLiveTicket } from '@server/auth/live'

// ===== Schemas TypeBox (para validação + Swagger) =====

const Email = t.String({ format: 'email', maxLength: ACCOUNT_LIMITS.email, description: 'E-mail' })

const NewPassword = t.String({
  minLength: ACCOUNT_LIMITS.passwordMin,
  maxLength: ACCOUNT_LIMITS.password,
  description: 'Senha, de 6 a 72 caracteres',
})
const LinkToken = t.String({ minLength: 1, maxLength: 200, description: 'O código do link (`?token=`)' })

const RegisterBodySchema = t.Object({
  name: t.String({ minLength: 1, maxLength: ACCOUNT_LIMITS.name, description: 'Nome' }),
  email: Email,
  password: NewPassword,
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
    emailVerified: t.Optional(t.Boolean()),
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
    emailVerified: t.Optional(t.Boolean()),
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

const DoneSchema = t.Object({ success: t.Literal(true) })
const DoneWithTokenSchema = t.Object({ success: t.Literal(true), token: LoginResponseSchema.properties.token })

const InvalidLink = {
  success: false as const,
  error: 'InvalidLink',
  message: 'Este link venceu ou já foi usado. Peça outro.',
}

const EmailTaken = { success: false as const, error: 'EmailTaken', message: 'Este e-mail já está em uso' }

/** A resposta de quem pediu um e-mail. Não diz se havia para quem mandar. */
async function emailResponse(set: Context['set'], ask: () => Promise<EmailRequest>) {
  try {
    const request = await ask()
    if (request.ok) return { success: true as const }
    set.status = 429
    set.headers['Retry-After'] = String(request.retryAfter)
    const message = `Muitos pedidos. Tente de novo em ${request.retryAfter} segundos.`
    return { success: false as const, error: 'TooManyAttempts', message }
  } catch (error: unknown) {
    const classified = failure(error)
    set.status = classified.status as 500 | 503
    return { success: false as const, error: classified.error, message: classified.message }
  }
}

const emailResponses = {
  200: DoneSchema,
  429: AuthErrorResponseSchema,
  500: AuthErrorResponseSchema,
  503: AuthErrorResponseSchema,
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
            message: `Muitos cadastros vindos deste endereço. Tente de novo em ${account.retryAfter} segundos.`,
          }
        }
        if (!account.ok && account.closed) {
          set.status = 403
          return { success: false as const, error: 'RegistrationClosed', message: 'O cadastro está fechado.' }
        }
        if (!account.ok) {
          set.status = 422
          return { success: false as const, error: 'ValidationError', message: 'Este e-mail já está em uso' }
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
        403: AuthErrorResponseSchema,
        422: AuthErrorResponseSchema,
        429: AuthErrorResponseSchema,
        500: AuthErrorResponseSchema,
      },
      detail: {
        summary: 'Criar conta',
        description:
          'Cria a conta e já entra nela, como em `/login`: grava o cookie ou devolve `token`. Responde 422 se o e-mail está em uso ou se os dados são inválidos, 403 se o cadastro está fechado (`AUTH_REGISTRATION=closed`), e 429 depois de muitas contas criadas ou tentativas do mesmo endereço.',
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
            message: `Muitas tentativas de login. Tente de novo em ${login.retryAfter} segundos.`,
          }
        }
        if (!login.ok) {
          set.status = 401
          return {
            success: false as const,
            error: 'InvalidCredentials',
            message: 'E-mail ou senha incorretos.',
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

  // ───── Esqueci a senha ─────
  .post(
    '/password/forgot',
    (ctx) => emailResponse(ctx.set, () => requestPasswordReset(ctx.body.email, buildRequestContext(ctx).ip)),
    {
      body: t.Object({ email: Email }),
      response: emailResponses,
      detail: {
        summary: 'Esqueci a senha',
        description:
          'Manda o link para criar uma senha nova. Responde 200 exista a conta ou não. Passada a cota do e-mail (`AUTH_EMAILS_PER_HOUR`), continua 200 e nada é enviado. 429 depois de muitos pedidos do mesmo IP, e 503 se o servidor não tem como enviar e-mail.',
      },
    },
  )
  .post(
    '/password/reset',
    async (ctx) => {
      const { body, set } = ctx
      try {
        if (await resetPassword(body.token, body.password, buildRequestContext(ctx))) return { success: true as const }
        set.status = 400
        return InvalidLink
      } catch (error: unknown) {
        const classified = failure(error)
        set.status = classified.status as 422 | 500
        return { success: false as const, error: classified.error, message: classified.message }
      }
    },
    {
      body: t.Object({ token: LinkToken, password: NewPassword }),
      response: {
        200: DoneSchema,
        400: AuthErrorResponseSchema,
        422: AuthErrorResponseSchema,
        500: AuthErrorResponseSchema,
      },
      detail: {
        summary: 'Trocar a senha pelo link',
        description:
          'Troca a senha com o código recebido por e-mail e encerra as sessões da pessoa em todos os aparelhos. O código vale por 1 hora e uma vez só; depois, 400.',
      },
    },
  )

  // ───── Confirmar o e-mail ─────
  .post(
    '/email/verify',
    async (ctx) => {
      const { body, set } = ctx
      try {
        const context = buildRequestContext(ctx)
        const guard = getAuthManager().freshGuard(undefined, context)
        const result = await verifyEmail(body.token, { guard, context })
        if (result.ok) return { success: true as const, ...issuedToken(guard) }
        set.status = result.reason === 'taken' ? 409 : 400
        return result.reason === 'taken' ? EmailTaken : InvalidLink
      } catch (error: unknown) {
        const classified = failure(error)
        set.status = classified.status as 500
        return { success: false as const, error: classified.error, message: classified.message }
      }
    },
    {
      body: t.Object({ token: LinkToken }),
      response: {
        200: DoneWithTokenSchema,
        400: AuthErrorResponseSchema,
        409: AuthErrorResponseSchema,
        500: AuthErrorResponseSchema,
      },
      detail: {
        summary: 'Confirmar o e-mail pelo link',
        description:
          'Confirma o e-mail da conta com o código recebido; se era uma troca, passa a valer o novo, o endereço antigo é avisado e as outras sessões e tokens da pessoa deixam de valer. Quem confirma logado nessa conta continua, com um cookie ou `token` novo. O código vale por 24 horas e uma vez só; depois, 400. Responde 409 se outra conta já usa o e-mail.',
      },
    },
  )

  .post(
    '/email/undo',
    async ({ body, set }) => {
      try {
        const result = await undoEmailChange(body.token)
        if (result.ok) return { success: true as const, resetToken: result.resetToken }
        set.status = result.reason === 'taken' ? 409 : 400
        return result.reason === 'taken' ? EmailTaken : InvalidLink
      } catch (error: unknown) {
        const classified = failure(error)
        set.status = classified.status as 500
        return { success: false as const, error: classified.error, message: classified.message }
      }
    },
    {
      body: t.Object({ token: LinkToken }),
      response: {
        200: t.Object({
          success: t.Literal(true),
          resetToken: t.String({ description: 'Código para criar a senha nova, em `/password/reset`' }),
        }),
        400: AuthErrorResponseSchema,
        409: AuthErrorResponseSchema,
        500: AuthErrorResponseSchema,
      },
      detail: {
        summary: 'Desfazer a troca de e-mail',
        description:
          'Com o código que foi para o endereço antigo, volta o e-mail da conta, encerra todas as sessões e tokens e anula a senha: crie outra com `resetToken`. O código vale por 7 dias e uma vez só; depois, 400.',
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
          message: 'Você saiu da conta.',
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

  // ───── Trocar a senha ─────
  .post(
    '/password/change',
    async (ctx) => {
      const { auth: guard, body, set } = ctx
      try {
        const result = await changeOwnPassword(
          { guard, context: buildRequestContext(ctx) },
          body.current,
          body.password,
        )
        if (result.ok) return { success: true as const, ...issuedToken(guard) }
        if (result.retryAfter === undefined) {
          set.status = 403
          return { success: false as const, error: 'WrongPassword', message: 'A senha atual está errada.' }
        }
        set.status = 429
        set.headers['Retry-After'] = String(result.retryAfter)
        const message = `Muitas tentativas. Tente de novo em ${result.retryAfter} segundos.`
        return { success: false as const, error: 'TooManyAttempts', message }
      } catch (error: unknown) {
        const classified = failure(error)
        set.status = classified.status as 422 | 500
        return { success: false as const, error: classified.error, message: classified.message }
      }
    },
    {
      body: t.Object({
        current: t.String({ minLength: 1, maxLength: ACCOUNT_LIMITS.password, description: 'Senha atual' }),
        password: NewPassword,
      }),
      response: {
        200: DoneWithTokenSchema,
        401: AuthErrorResponseSchema,
        403: AuthErrorResponseSchema,
        422: AuthErrorResponseSchema,
        429: AuthErrorResponseSchema,
        500: AuthErrorResponseSchema,
      },
      detail: {
        summary: 'Trocar a senha',
        description:
          'Troca a senha de quem está logado. As outras sessões e tokens da pessoa deixam de valer. A sessão de quem pediu continua, com um cookie novo; com o guard `token`, use o `token` da resposta dali em diante. 403 se a senha atual está errada, e 429 depois de cinco tentativas por minuto.',
        security: [{ sessao: [] }, { bearer: [] }],
      },
    },
  )

  // ───── Pedir a confirmação do e-mail ─────
  .post(
    '/email/verification',
    (ctx) => emailResponse(ctx.set, () => requestEmailVerification(ctx.user, buildRequestContext(ctx).ip)),
    {
      response: { ...emailResponses, 401: AuthErrorResponseSchema },
      detail: {
        summary: 'Pedir a confirmação do e-mail',
        description:
          'Manda a quem está logado o link que confirma o e-mail da conta. 429 depois de muitos pedidos, e 503 se o servidor não tem como enviar e-mail.',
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
