/**
 * O login do site nos Live Components: quem entrou tem `$auth`, sem nada a escrever.
 *
 * A conexão Live não recebe o cookie de sessão. A página pede um bilhete de uso único (`GET /api/auth/live-ticket`,
 * que só responde a ela mesma) e o entrega ao conectar. Por isso uma página de outro site que abra o WebSocket
 * daqui entra como anônima, mesmo que o navegador mande os cookies da pessoa.
 *
 * `$auth.session` traz o `toJSON()` da conta, com `id` em texto, `roles` e `permissions`.
 */
import { AuthenticatedContext } from '@fluxstack/live'
import type { LiveAuthContext, LiveAuthCredentials, LiveAuthProvider } from '@fluxstack/live'
import { getLiveServer } from '@core/server/live/live-server'
import { authConfig } from '@config/system/auth.config'
import { sessionUser } from './guards/SessionGuard'
import { getAuthManager, getLiveTickets, getSessionManager } from './index'

const TICKET_SECONDS = 30

/** As permissões de cada papel. Uma conta com `getPermissions()` diz as suas, e esta lista não vale para ela. */
const ROLE_PERMISSIONS = new Map([['admin', ['users.delete', 'chat.admin']]])

/** Troca uma sessão que vale por um bilhete para a conexão Live. */
export async function issueLiveTicket(sessionId: string): Promise<string> {
  const ticket = crypto.randomUUID()
  await getLiveTickets().set(`live_ticket:${ticket}`, sessionId, TICKET_SECONDS)
  return ticket
}

/** O papel, a senha ou o nome de alguém mudou, ou a conta foi apagada: vale já nas telas que ela tem abertas. */
export async function accountChanged(userId: string | number): Promise<void> {
  await getLiveServer()?.refreshAuth((auth) => auth.session?.id === String(userId))
}

export class SessionLiveAuth implements LiveAuthProvider {
  readonly name = 'session'
  /** A sessão de cada conexão. Fora do `$auth`, que o app pode mandar para a tela. */
  private readonly sessions = new WeakMap<LiveAuthContext, string>()
  private readonly timer: ReturnType<typeof setInterval>
  private readonly forget: () => void
  private checking = false

  constructor() {
    this.forget = getSessionManager().onEnd(async (sessionId) => {
      await getLiveServer()?.refreshAuth((auth) => this.sessions.get(auth) === sessionId)
    })
    // Sessão que venceu, ou conta alterada por fora do app, não avisam.
    this.timer = setInterval(() => void this.check(), authConfig.sessions.liveCheckSeconds * 1000)
    this.timer.unref?.()
  }

  async authenticate({ ticket }: LiveAuthCredentials): Promise<LiveAuthContext | null> {
    if (typeof ticket !== 'string') return null
    const key = `live_ticket:${ticket}`
    const sessionId = await getLiveTickets().get<string>(key)
    if (!sessionId || !(await getLiveTickets().delete(key))) return null
    return this.contextOf(sessionId, Date.now())
  }

  async refresh(context: LiveAuthContext, usedAt: number): Promise<LiveAuthContext | null> {
    const sessionId = this.sessions.get(context)
    return sessionId ? this.contextOf(sessionId, usedAt) : null
  }

  /** Confere todas as conexões. */
  async check(): Promise<void> {
    if (this.checking) return
    this.checking = true
    await getLiveServer()
      ?.refreshAuth((auth) => this.sessions.has(auth))
      .finally(() => {
        this.checking = false
      })
  }

  stop(): void {
    clearInterval(this.timer)
    this.forget()
  }

  private async contextOf(sessionId: string, usedAt: number): Promise<LiveAuthContext | null> {
    const manager = getAuthManager()
    const provider = manager.getProvider(manager.getConfig().guards.session?.provider ?? 'users')
    const user = provider && (await sessionUser(getSessionManager(), provider, sessionId, usedAt))
    // Saiu enquanto a conta era lida: o aviso do logout já passou, e esta conexão ainda não tinha login.
    if (!user || !(await getSessionManager().read(sessionId))) return null
    const roles = user.getRoles?.() ?? []
    const context = new AuthenticatedContext({
      ...user.toJSON(),
      id: String(user.getAuthId()),
      roles,
      permissions: user.getPermissions?.() ?? roles.flatMap((role) => ROLE_PERMISSIONS.get(role) ?? []),
    })
    this.sessions.set(context, sessionId)
    return context
  }
}
