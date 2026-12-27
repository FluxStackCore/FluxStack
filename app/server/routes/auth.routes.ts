/**
 * FluxStack Auth Routes
 *
 * Endpoints de autenticação:
 * - POST /api/auth/register — Registrar novo usuário
 * - POST /api/auth/login    — Login (email + password)
 * - POST /api/auth/logout   — Logout (destroi sessão)
 * - GET  /api/auth/me       — Retorna usuário autenticado
 * - GET  /api/auth/session  — Quem está logado neste navegador, ou null
 */

import { Elysia, t } from 'elysia'
import { auth, buildRequestContext, getAuthManager } from '@server/auth'
import type { Guard } from '@server/auth'
import { classifyAuthError } from '@server/auth/errors'
import { attemptLogin, registerUser } from '@server/auth/accounts'
import { ACTION_GUARD } from '@server/auth/action'

// ===== Schemas TypeBox (para validação + Swagger) =====

const RegisterBodySchema = t.Object({
  name: t.String({ minLength: 1, description: 'User name' }),
  email: t.String({ format: 'email', description: 'User email' }),
  password: t.String({ minLength: 6, description: 'User password (min 6 chars)' }),
})

const LoginBodySchema = t.Object({
  email: t.String({ format: 'email', description: 'User email' }),
  password: t.String({ minLength: 1, description: 'User password' }),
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
  token: t.Optional(t.String({ description: 'Bearer token (only for token guard)' })),
})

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
        const user = await registerUser(
          { name: body.name, email: body.email, password: body.password },
          buildRequestContext(ctx),
        )
        if (!user) {
          set.status = 422
          return { success: false as const, error: 'ValidationError', message: 'Email already in use' }
        }

        set.status = 201
        return {
          success: true as const,
          user: user.toJSON(),
        }
      } catch (error: unknown) {
        const classified = classifyAuthError(error)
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
        201: AuthUserResponseSchema,
        422: AuthErrorResponseSchema,
        500: AuthErrorResponseSchema,
      },
      detail: {
        summary: 'Register',
        description: 'Create a new user account and auto-login',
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

        // Montar response
        const response: {
          success: true
          user: ReturnType<typeof user.toJSON>
          token?: string
        } = {
          success: true as const,
          user: user.toJSON(),
        }

        // Se for token guard, incluir token na response
        if ('getLastGeneratedToken' in guard) {
          const tokenGuard = guard as Guard & { getLastGeneratedToken(): string | null }
          const token = tokenGuard.getLastGeneratedToken()
          if (token) {
            response.token = token
          }
        }

        return response
      } catch (error: unknown) {
        const classified = classifyAuthError(error)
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
        summary: 'Login',
        description: 'Authenticate with email and password. Returns user data and session cookie (or token).',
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
        summary: 'Browser Session',
        description:
          'Who is logged in with the session cookie, or null. Pages are cached and shared, so they ask here.',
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
        const classified = classifyAuthError(error)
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
        500: AuthErrorResponseSchema,
      },
      detail: {
        summary: 'Logout',
        description: 'Destroy the current session and clear the cookie.',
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
      },
      detail: {
        summary: 'Current User',
        description: 'Returns the currently authenticated user.',
      },
    },
  )
