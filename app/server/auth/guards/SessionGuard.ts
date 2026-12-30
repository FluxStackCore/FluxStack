/**
 * FluxStack Auth - Session Guard
 *
 * Guard baseado em session cookie. Padrão para SPAs que se comunicam
 * com a API via fetch/axios (mesma origem ou CORS com credentials).
 *
 * Fluxo:
 * 1. POST /login → attempt() → valida credenciais → cria sessão → seta cookie
 * 2. Requests seguintes → cookie enviado automaticamente → user() resolve da sessão
 * 3. POST /logout → logout() → destroi sessão → remove cookie
 */

import { createHash } from 'node:crypto'
import type { Guard, Authenticatable, UserProvider, RequestContext } from '../contracts'
import { Hash } from '../HashManager'
import type { SessionManager } from '../sessions/SessionManager'
import { LOGIN_COOKIE } from '@app/shared/login-cookie'

/** Muda quando a senha muda. Não é a senha nem o hash dela, que não precisam ir para o storage das sessões. */
const passwordMark = (user: Authenticatable) =>
  createHash('sha256').update(`sessão:${user.getAuthPassword()}`).digest('hex').slice(0, 32)

/**
 * Quem está numa sessão, ou null se ela venceu, se a conta foi apagada ou se a senha mudou depois do login.
 * `usedAt`: quando a pessoa usou o site, para renovar o prazo.
 */
export async function sessionUser(
  sessions: SessionManager,
  provider: UserProvider,
  sessionId: string,
  usedAt = Date.now(),
): Promise<Authenticatable | null> {
  const data = await sessions.read(sessionId)
  if (!data?.userId) return null
  const user = await provider.retrieveById(data.userId as string | number)
  if (!user || data._password !== passwordMark(user)) return null
  await sessions.renew(sessionId, data, usedAt)
  return user
}

export class SessionGuard implements Guard {
  readonly name: string
  private provider: UserProvider
  private sessions: SessionManager
  private request: RequestContext | null = null

  /** Cache do usuário para a request atual (evita múltiplas queries) */
  private resolvedUser: Authenticatable | null | undefined = undefined

  constructor(name: string, provider: UserProvider, sessions: SessionManager) {
    this.name = name
    this.provider = provider
    this.sessions = sessions
  }

  setRequest(context: RequestContext): void {
    this.request = context
    // Reset cache para nova request
    this.resolvedUser = undefined
  }

  async user(): Promise<Authenticatable | null> {
    // Cache per-request
    if (this.resolvedUser !== undefined) {
      return this.resolvedUser
    }

    this.resolvedUser = null

    if (!this.request) return null

    const sessionId = await this.activeSessionId()
    if (sessionId) this.resolvedUser = await sessionUser(this.sessions, this.provider, sessionId)

    return this.resolvedUser
  }

  /** O id da sessão de quem está logado. É o valor do cookie: nunca o devolva ao navegador. */
  async sessionId(): Promise<string | null> {
    return (await this.user()) ? this.activeSessionId() : null
  }

  async id(): Promise<string | number | null> {
    const user = await this.user()
    return user?.getAuthId() ?? null
  }

  async check(): Promise<boolean> {
    return (await this.user()) !== null
  }

  async guest(): Promise<boolean> {
    return (await this.user()) === null
  }

  async attempt(credentials: Record<string, unknown>, _remember?: boolean): Promise<Authenticatable | null> {
    // 1. Buscar usuário pelas credenciais (SEM password)
    const user = await this.provider.retrieveByCredentials(credentials)
    if (!user) {
      await Hash.checkNothing(String(credentials.password ?? ''))
      return null
    }

    // 2. Validar password
    const valid = await this.provider.validateCredentials(user, credentials)
    if (!valid) return null

    // 3. Login
    await this.login(user)

    return user
  }

  async login(user: Authenticatable, _remember?: boolean): Promise<void> {
    if (!this.request) {
      throw new Error('SessionGuard: request context not set. Call setRequest() first.')
    }

    const config = this.sessions.getConfig()

    // 1. Regenerar sessão (ou criar nova) para prevenir session fixation
    const existingSessionId = await this.activeSessionId()
    for (const id of this.sessionIds()) {
      if (id !== existingSessionId) await this.sessions.destroy(id)
    }
    let sessionId: string

    if (existingSessionId) {
      sessionId = await this.sessions.regenerate(existingSessionId)
    } else {
      sessionId = await this.sessions.create({})
    }

    // 2. Salvar userId na sessão
    await this.sessions.assignTo(user.getAuthId(), sessionId, { _password: passwordMark(user) })

    // 3. Setar cookies
    const { secure, sameSite, path, domain } = config
    const options = { maxAge: config.maxLifetime, secure, sameSite, path, domain }
    this.request.setCookie(config.cookieName, sessionId, { ...options, httpOnly: config.httpOnly })
    this.request.setCookie(LOGIN_COOKIE, crypto.randomUUID().slice(0, 8), { ...options, httpOnly: false })

    // 4. Cache do usuário para esta request
    this.resolvedUser = user
  }

  async logout(): Promise<void> {
    if (!this.request) return

    const config = this.sessions.getConfig()

    // 1. Destruir a sessão (todas que o navegador trouxe: ver sessionIds)
    for (const id of this.sessionIds()) await this.sessions.destroy(id)

    // 2. Remover cookie
    this.request.removeCookie(config.cookieName)
    const { secure, sameSite, path, domain } = config
    this.request.setCookie(LOGIN_COOKIE, '', { maxAge: 0, httpOnly: false, secure, sameSite, path, domain })

    // 3. Limpar cache
    this.resolvedUser = null
  }

  async validate(credentials: Record<string, unknown>): Promise<boolean> {
    const user = await this.provider.retrieveByCredentials(credentials)
    if (!user) return false
    return this.provider.validateCredentials(user, credentials)
  }

  /**
   * Session IDs que o navegador trouxe. Costuma ser um, mas ele manda dois cookies de
   * mesmo nome quando foram gravados com path ou domínio diferentes, e o velho pode vir antes.
   */
  private sessionIds(): string[] {
    if (!this.request) return []

    const { cookieName } = this.sessions.getConfig()
    const ids = new Set([this.request.cookie[cookieName]?.value ?? ''])
    for (const part of this.request.headers.cookie?.split(';') ?? []) {
      const [name, value = ''] = part.trim().split('=')
      if (name === cookieName) ids.add(value)
    }
    ids.delete('')
    return [...ids]
  }

  /** O primeiro que ainda tem alguém logado; sem nenhum, o primeiro que existe. */
  private async activeSessionId(): Promise<string | null> {
    let anonymous: string | null = null
    for (const id of this.sessionIds()) {
      const data = await this.sessions.read(id)
      if (data?.userId) return id
      if (data) anonymous ??= id
    }
    return anonymous
  }
}
