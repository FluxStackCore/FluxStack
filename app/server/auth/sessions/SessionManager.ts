/**
 * FluxStack Auth - Session Manager
 *
 * Gerencia sessões de usuários usando o cache system modular.
 * Cada sessão é um registro no cache com TTL automático.
 *
 * O prazo (`lifetime`) recomeça enquanto a pessoa usa o site, até `maxLifetime` contado do login.
 * O cookie dura `maxLifetime`: quem decide se a sessão ainda vale é o servidor.
 *
 * ```ts
 * const sessionId = await sessionManager.create({ userId: 1 })
 * const data = await sessionManager.read(sessionId)
 * await sessionManager.destroy(sessionId)
 * ```
 */

import type { CacheDriver } from '@server/cache/contracts'
import { cacheManager } from '@server/cache'
import { KeyedQueue } from '@server/cache/KeyedQueue'
import { addToUserList, takeUserList, type UserList } from '../userList'

export interface SessionData {
  [key: string]: unknown
}

export interface SessionConfig {
  /** Segundos sem uso até a sessão vencer (default: 7200 = 2h) */
  lifetime: number
  /** Segundos do login até ela vencer mesmo em uso (default: 604800 = 7 dias) */
  maxLifetime: number
  /** Nome do cookie (default: 'fluxstack_session') */
  cookieName: string
  /** Cookie httpOnly (default: true) */
  httpOnly: boolean
  /** Cookie secure (default: false em dev, true em prod) */
  secure: boolean
  /** Cookie sameSite (default: 'lax') */
  sameSite: 'strict' | 'lax' | 'none'
  /** Cookie path (default: '/') */
  path: string
  /** Cookie domain (default: undefined = current domain) */
  domain?: string
  /** Sessões abertas por usuário; ao passar, a mais antiga dele sai (default: 20; 0 = sem teto) */
  maxPerUser: number
}

/** Renovar grava no storage: só depois desta parte do prazo. */
const RENEW_AFTER = 0.1

const DEFAULT_CONFIG: SessionConfig = {
  lifetime: 7200,
  maxLifetime: 604_800,
  cookieName: 'fluxstack_session',
  httpOnly: true,
  secure: false,
  sameSite: 'lax',
  path: '/',
  maxPerUser: 20,
}

export class SessionManager {
  private cache: CacheDriver
  private config: SessionConfig
  /** Quem grava e quem encerra a mesma sessão esperam um pelo outro: a encerrada não volta. */
  private writes = new KeyedQueue()
  private readonly endListeners = new Set<(sessionId: string) => unknown>()

  constructor(cache?: CacheDriver, config?: Partial<SessionConfig>) {
    this.cache = cache ?? cacheManager.driver()
    this.config = { ...DEFAULT_CONFIG, ...config }
  }

  /**
   * Cria uma nova sessão e retorna o ID.
   */
  async create(data: SessionData = {}): Promise<string> {
    const sessionId = this.generateId()
    await this.save(sessionId, { _createdAt: Date.now(), ...data })
    return sessionId
  }

  /**
   * Lê os dados de uma sessão.
   */
  async read(sessionId: string): Promise<SessionData | null> {
    return this.cache.get<SessionData>(this.cacheKey(sessionId))
  }

  /**
   * Atualiza os dados de uma sessão (merge com dados existentes).
   */
  async update(sessionId: string, data: SessionData): Promise<void> {
    await this.change(sessionId, (existing) => ({ ...existing, ...data }))
  }

  private change(sessionId: string, apply: (existing: SessionData) => SessionData): Promise<void> {
    return this.writes.run(sessionId, async () => {
      const existing = await this.read(sessionId)
      if (existing) await this.save(sessionId, apply(existing))
    })
  }

  private async save(sessionId: string, data: SessionData): Promise<void> {
    const { lifetime, maxLifetime } = this.config
    const age = (Date.now() - Number(data._loginAt ?? data._createdAt ?? 0)) / 1000
    const ttl = Math.floor(Math.min(lifetime, maxLifetime - age))
    if (ttl > 0) await this.cache.set(this.cacheKey(sessionId), { ...data, _usedAt: Date.now() }, ttl)
    else await this.cache.delete(this.cacheKey(sessionId))
  }

  /** A pessoa usou o site: o prazo recomeça. `usedAt`: quando foi, se não agora. */
  async renew(sessionId: string, data: SessionData, usedAt = Date.now()): Promise<void> {
    if (usedAt - Number(data._usedAt ?? 0) > this.config.lifetime * 1000 * RENEW_AFTER) await this.update(sessionId, {})
  }

  /**
   * Define um valor específico na sessão.
   */
  async put(sessionId: string, key: string, value: unknown): Promise<void> {
    await this.update(sessionId, { [key]: value })
  }

  /**
   * Remove um valor específico da sessão.
   */
  async forget(sessionId: string, key: string): Promise<void> {
    await this.change(sessionId, ({ [key]: _removed, ...rest }) => rest)
  }

  /**
   * Destroi uma sessão.
   */
  async destroy(sessionId: string): Promise<void> {
    if (await this.writes.run(sessionId, () => this.cache.delete(this.cacheKey(sessionId)))) {
      for (const listener of this.endListeners) await listener(sessionId)
    }
  }

  /** Chama `listener` quando uma sessão é encerrada (não quando vence). Devolve como parar. */
  onEnd(listener: (sessionId: string) => unknown): () => void {
    this.endListeners.add(listener)
    return () => this.endListeners.delete(listener)
  }

  /** Liga a sessão a quem entrou e encerra as mais antigas dessa pessoa além de `maxPerUser`. */
  async assignTo(userId: string | number, sessionId: string, data: SessionData = {}): Promise<void> {
    await this.update(sessionId, { ...data, userId, _loginAt: Date.now() })
    const { maxPerUser, maxLifetime } = this.config
    for (const old of await addToUserList(this.listOf(userId), sessionId, maxPerUser, maxLifetime)) {
      await this.destroy(old)
    }
  }

  /** Encerra todas as sessões da pessoa, em todos os aparelhos. */
  async endAll(userId: string | number): Promise<void> {
    for (const id of await takeUserList(this.listOf(userId))) await this.destroy(id)
  }

  private listOf(userId: string | number): UserList {
    return { cache: this.cache, key: `user_sessions:${userId}`, entryKey: (id) => this.cacheKey(id) }
  }

  /**
   * Regenera o ID da sessão (mantém os dados; os prazos recomeçam, porque é um login novo).
   * Importante após login para prevenir session fixation.
   */
  async regenerate(oldSessionId: string): Promise<string> {
    const { _createdAt, _loginAt, _usedAt, ...data } = (await this.read(oldSessionId)) ?? {}
    await this.destroy(oldSessionId)

    // A antiga pode já ter vencido: a nova precisa existir assim mesmo, senão o login se perde.
    return this.create(data)
  }

  /** Retorna a configuração de sessão */
  getConfig(): SessionConfig {
    return this.config
  }

  /** Gera um session ID criptograficamente seguro */
  private generateId(): string {
    const bytes = new Uint8Array(32)
    crypto.getRandomValues(bytes)
    return Array.from(bytes)
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('')
  }

  /** Chave no cache para a sessão */
  private cacheKey(sessionId: string): string {
    return `session:${sessionId}`
  }
}
