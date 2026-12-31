/**
 * Plugin Client Hook Registry
 *
 * Singleton registry where server-side plugins register JavaScript code
 * to be executed on the client. The client fetches these hooks via
 * GET /api/__plugins/client-hooks and executes them at the right moment
 * (e.g., when Eden Treaty initializes, when LiveComponents WebSocket connects).
 *
 * Plugins call `pluginClientHooks.register(hookName, jsCode)` during their
 * setup phase to inject client-side behavior.
 *
 * Obsoleto: o texto roda com `new Function`, que uma CSP sem 'unsafe-eval' bloqueia. Continua nesta versão, com aviso,
 * e sai na próxima.
 *
 * Built-in hook points:
 * - 'onEdenInit'    — runs after the Eden Treaty client is created
 * - 'onLiveConnect'  — runs when the LiveComponents WebSocket connects
 */

import { createHash, createHmac, randomBytes } from 'crypto'
import { logger } from '../utils/logger/index'

class PluginClientHookRegistry {
  private hooks = new Map<string, string[]>()
  private _cachedSignature: string | null = null
  private _cachedHash: string | null = null
  private warned = new Set<string>()

  /**
   * Register a JavaScript code string to be executed on the client
   * for the given hook name.
   *
   * @param hookName - The hook point name (e.g., 'onEdenInit', 'onLiveConnect')
   * @param jsCode - JavaScript code string to execute on the client
   * @param plugin - Nome de quem registra, para o aviso
   */
  register(hookName: string, jsCode: string, plugin?: string): void {
    // O plugin de CSRF registra o código dele para as versões antigas do framework. Aqui, quem põe o token é
    // core/client/csrf-fetch.ts.
    if (plugin === 'csrf-protection' && hookName === 'onEdenInit') return
    const who = plugin ? `O plugin '${plugin}'` : 'Um plugin'
    if (!this.warned.has(who)) {
      this.warned.add(who)
      logger.warn(
        `${who} manda código para o navegador como texto (clientHooks.register). Ainda funciona, mas sai na próxima ` +
          "versão, e uma Content-Security-Policy sem 'unsafe-eval' o bloqueia. Quem mantém o plugin deve publicar esse " +
          'código como módulo, e o projeto o importa: https://github.com/FluxStackCore/FluxStack/blob/main/LLMD/resources/plugins-external.md#browser-code',
      )
    }
    const existing = this.hooks.get(hookName)
    if (existing) {
      existing.push(jsCode)
    } else {
      this.hooks.set(hookName, [jsCode])
    }
    this._cachedSignature = null // invalidate on change
    this._cachedHash = null
  }

  /**
   * Get all registered hooks as a plain object.
   * Used by the HTTP endpoint to serialize the response.
   */
  getHooks(): Record<string, string[]> {
    const result: Record<string, string[]> = {}
    for (const [name, codes] of this.hooks) {
      result[name] = [...codes]
    }
    return result
  }

  /**
   * Get code strings for a specific hook name.
   */
  getHook(name: string): string[] {
    return this.hooks.get(name) ? [...this.hooks.get(name)!] : []
  }

  /**
   * Get HMAC-SHA256 signature of the hooks payload.
   * Uses a per-process secret (random on startup) so the signature
   * is only valid for this server instance.
   *
   * The client receives this signature via WebSocket (CONNECTION_ESTABLISHED)
   * and verifies it against the HTTP response to prevent injection.
   */
  getSignature(): string {
    if (this._cachedSignature) return this._cachedSignature
    if (!this._secret) this._secret = randomBytes(32)
    const payload = JSON.stringify(this.getHooks())
    this._cachedSignature = createHmac('sha256', this._secret).update(payload).digest('hex')
    return this._cachedSignature
  }

  /** Resumo do que está registrado: vai em toda página montada, e só é refeito quando algo muda. */
  getHash(): string {
    this._cachedHash ??= `sha256-${createHash('sha256').update(JSON.stringify(this.getHooks())).digest('hex')}`
    return this._cachedHash
  }

  /** @internal Per-process secret for HMAC signing */
  private _secret: Buffer | null = null

  /**
   * Get hooks + signature for the HTTP response.
   */
  getSignedResponse(): { hooks: Record<string, string[]>; signature: string } {
    return {
      hooks: this.getHooks(),
      signature: this.getSignature(),
    }
  }

  /**
   * Clear all registered hooks. Useful for testing.
   */
  clear(): void {
    this.hooks.clear()
    this.warned.clear()
    this._cachedSignature = null
    this._cachedHash = null
  }
}

export const pluginClientHooks = new PluginClientHookRegistry()
export type { PluginClientHookRegistry }
