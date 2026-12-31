/**
 * FluxStack Auth - Token Guard
 *
 * Guard baseado em Bearer token (header Authorization).
 * Para APIs consumidas por mobile apps, CLIs, integrações.
 *
 * Fluxo:
 * 1. Client envia: Authorization: Bearer <token>
 * 2. Guard busca user pelo token no provider
 * 3. Se válido, user está autenticado
 *
 * Tokens são armazenados no cache com referência ao userId.
 */

import type { Guard, Authenticatable, UserProvider, RequestContext } from '../contracts'
import { Hash } from '../HashManager'
import { accountMark, isSameAccount } from '../passwordMark'
import type { CacheDriver } from '@server/cache/contracts'
import { addToUserList, takeUserList } from '../userList'

interface StoredToken {
  userId: string | number
  createdAt: number
  expiresAt: number | null
  /** Os guardados antes da 1.25 não têm. */
  passwordMark?: string
}

export class TokenGuard implements Guard {
  readonly name: string
  private provider: UserProvider
  private cache: CacheDriver
  private request: RequestContext | null = null
  private tokenTtl: number
  private maxPerUser: number

  /** Cache do usuário para a request atual */
  private resolvedUser: Authenticatable | null | undefined = undefined

  /** Last generated token (stored temporarily for the login response) */
  private _lastGeneratedToken: string | null = null

  constructor(
    name: string,
    provider: UserProvider,
    cache: CacheDriver,
    tokenTtlSeconds: number = 86400, // 24h default
    maxPerUser: number = 20, // 0 = sem teto
  ) {
    this.name = name
    this.provider = provider
    this.cache = cache
    this.tokenTtl = tokenTtlSeconds
    this.maxPerUser = maxPerUser
  }

  setRequest(context: RequestContext): void {
    this.request = context
    this.resolvedUser = undefined
    // Nunca carregar um token plain-text de uma request anterior para a próxima.
    this._lastGeneratedToken = null
  }

  async user(): Promise<Authenticatable | null> {
    if (this.resolvedUser !== undefined) {
      return this.resolvedUser
    }

    this.resolvedUser = null

    if (!this.request) return null

    // 1. Extrair token do header Authorization
    const token = this.getBearerToken()
    if (!token) return null

    // 2. Buscar token no cache
    const tokenData = await this.cache.get<StoredToken>(`auth_token:${this.hashToken(token)}`)
    if (!tokenData) return null

    // 3. Verificar expiração
    if (tokenData.expiresAt && Date.now() > tokenData.expiresAt) {
      await this.cache.delete(`auth_token:${this.hashToken(token)}`)
      return null
    }

    // 4. Buscar usuário. Trocou a senha ou o e-mail depois de entrar: o token não vale mais.
    const user = await this.provider.retrieveById(tokenData.userId)
    if (user && (tokenData.passwordMark === undefined || isSameAccount(tokenData.passwordMark, user))) {
      this.resolvedUser = user
    }

    return this.resolvedUser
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

  async attempt(credentials: Record<string, unknown>): Promise<Authenticatable | null> {
    // 1. Buscar user
    const user = await this.provider.retrieveByCredentials(credentials)
    if (!user) {
      await Hash.checkNothing(String(credentials.password ?? ''))
      return null
    }

    // 2. Validar password
    const valid = await this.provider.validateCredentials(user, credentials)
    if (!valid) return null

    // 3. Gerar e armazenar token
    await this.login(user)

    return user
  }

  async login(user: Authenticatable): Promise<void> {
    // Gerar token
    const token = this.generateToken()
    const hashedToken = this.hashToken(token)

    // Armazenar no cache
    const tokenData: StoredToken = {
      userId: user.getAuthId(),
      createdAt: Date.now(),
      expiresAt: this.tokenTtl > 0 ? Date.now() + this.tokenTtl * 1000 : null,
      passwordMark: accountMark(user),
    }
    await this.cache.set(`auth_token:${hashedToken}`, tokenData, this.tokenTtl || undefined)

    // Anotar na lista do usuário (para revogar todos) e revogar os mais antigos além do teto
    const list = this.tokensOf(user.getAuthId())
    const excess = await addToUserList(list, hashedToken, this.maxPerUser, this.tokenTtl || undefined)
    for (const old of excess) await this.cache.delete(list.entryKey(old))

    // Cache do user
    this.resolvedUser = user

    // Salvar token plain-text temporariamente para a response poder retorná-lo
    this._lastGeneratedToken = token
  }

  async logout(): Promise<void> {
    if (!this.request) return

    const token = this.getBearerToken()
    if (token) {
      await this.cache.delete(`auth_token:${this.hashToken(token)}`)
    }

    this.resolvedUser = null
  }

  async validate(credentials: Record<string, unknown>): Promise<boolean> {
    const user = await this.provider.retrieveByCredentials(credentials)
    if (!user) return false
    return this.provider.validateCredentials(user, credentials)
  }

  /**
   * Revoga todos os tokens de um usuário.
   */
  async revokeAllTokens(userId: string | number): Promise<void> {
    const list = this.tokensOf(userId)
    for (const hashedToken of await takeUserList(list)) await this.cache.delete(list.entryKey(hashedToken))
  }

  private tokensOf(userId: string | number) {
    return { cache: this.cache, key: `user_tokens:${userId}`, entryKey: (hashed: string) => `auth_token:${hashed}` }
  }

  /**
   * Retorna o último token gerado (para a response após login) e o **descarta**
   * imediatamente da memória da instância (one-shot). Evita que o token plain-text
   * permaneça acessível (debuggers, logs, memory dumps) após ser consumido.
   */
  getLastGeneratedToken(): string | null {
    const token = this._lastGeneratedToken ?? null
    this._lastGeneratedToken = null
    return token
  }

  /** Extrai Bearer token do header Authorization */
  private getBearerToken(): string | null {
    if (!this.request) return null

    const authHeader = this.request.headers['authorization'] ?? this.request.headers['Authorization']
    if (!authHeader?.startsWith('Bearer ')) return null

    return authHeader.slice(7)
  }

  /** Gera um token criptograficamente seguro */
  private generateToken(): string {
    const bytes = new Uint8Array(32)
    crypto.getRandomValues(bytes)
    return Array.from(bytes)
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('')
  }

  /** Hash do token para armazenamento (nunca guardar plain-text) */
  private hashToken(token: string): string {
    const hasher = new Bun.CryptoHasher('sha256')
    hasher.update(token)
    return hasher.digest('hex')
  }
}
