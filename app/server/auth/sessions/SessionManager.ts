/**
 * FluxStack Auth - Session Manager
 *
 * Gerencia sessões de usuários usando o cache system modular.
 * Cada sessão é um registro no cache com TTL automático.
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
import { addToUserList } from '../userList'

export interface SessionData {
  [key: string]: unknown
}

export interface SessionConfig {
  /** Tempo de vida da sessão em segundos (default: 7200 = 2h) */
  lifetime: number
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

const DEFAULT_CONFIG: SessionConfig = {
  lifetime: 7200,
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

  constructor(cache?: CacheDriver, config?: Partial<SessionConfig>) {
    this.cache = cache ?? cacheManager.driver()
    this.config = { ...DEFAULT_CONFIG, ...config }
  }

  /**
   * Cria uma nova sessão e retorna o ID.
   */
  async create(data: SessionData = {}): Promise<string> {
    const sessionId = this.generateId()
    await this.cache.set(this.cacheKey(sessionId), { _createdAt: Date.now(), ...data }, this.config.lifetime)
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
      if (existing) await this.cache.set(this.cacheKey(sessionId), apply(existing), this.config.lifetime)
    })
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
    await this.writes.run(sessionId, () => this.cache.delete(this.cacheKey(sessionId)))
  }

  /** Liga a sessão a quem entrou e encerra as mais antigas dessa pessoa além de `maxPerUser`. */
  async assignTo(userId: string | number, sessionId: string): Promise<void> {
    await this.update(sessionId, { userId, _loginAt: Date.now() })
    const list = { cache: this.cache, key: `user_sessions:${userId}`, entryKey: (id: string) => this.cacheKey(id) }
    const excess = await addToUserList(list, sessionId, this.config.maxPerUser, this.config.lifetime)
    for (const old of excess) await this.destroy(old)
  }

  /**
   * Regenera o ID da sessão (mantém os dados).
   * Importante após login para prevenir session fixation.
   */
  async regenerate(oldSessionId: string): Promise<string> {
    const data = await this.read(oldSessionId)
    await this.destroy(oldSessionId)

    // A antiga pode já ter vencido: a nova precisa existir assim mesmo, senão o login se perde.
    return this.create(data ?? {})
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
