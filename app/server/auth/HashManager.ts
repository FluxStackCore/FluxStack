/**
 * FluxStack Auth - Hash Manager
 *
 * Abstração de password hashing usando APIs nativas do Bun.
 * Suporta bcrypt e argon2id. Inclui needsRehash() para
 * migração transparente de algoritmos.
 *
 * ```ts
 * const hash = await Hash.make('my-password')
 * const valid = await Hash.check('my-password', hash)
 * ```
 */

import { processSingleton } from '@core/utils/process-singleton'

export type HashAlgorithm = 'bcrypt' | 'argon2id'

export interface HashOptions {
  algorithm?: HashAlgorithm
  /** Cost/rounds para bcrypt (default: 10) */
  bcryptRounds?: number
  /** Memory cost para argon2 em KiB (default: 65536) */
  argon2MemoryCost?: number
  /** Time cost para argon2 (default: 2) */
  argon2TimeCost?: number
}

export class HashManager {
  private algorithm: HashAlgorithm
  private bcryptRounds: number
  private argon2MemoryCost: number
  private argon2TimeCost: number

  constructor(options: HashOptions = {}) {
    this.algorithm = options.algorithm ?? 'bcrypt'
    this.bcryptRounds = options.bcryptRounds ?? 10
    this.argon2MemoryCost = options.argon2MemoryCost ?? 65536
    this.argon2TimeCost = options.argon2TimeCost ?? 2
  }

  /**
   * Cria hash de uma password.
   */
  async make(plaintext: string): Promise<string> {
    if (this.algorithm === 'argon2id') {
      return Bun.password.hash(plaintext, {
        algorithm: 'argon2id',
        memoryCost: this.argon2MemoryCost,
        timeCost: this.argon2TimeCost,
      })
    }

    return Bun.password.hash(plaintext, {
      algorithm: 'bcrypt',
      cost: this.bcryptRounds,
    })
  }

  /**
   * Verifica se plaintext corresponde ao hash.
   */
  async check(plaintext: string, hash: string): Promise<boolean> {
    return Bun.password.verify(plaintext, hash)
  }

  private decoy: Promise<string> | undefined

  /** Gasta o tempo de um `check` quando não há usuário: a demora não revela quais e-mails têm conta. */
  async checkNothing(plaintext: string): Promise<void> {
    this.decoy ??= this.make(crypto.randomUUID())
    await this.check(plaintext, await this.decoy)
  }

  /**
   * Senha errada numa conta de custo menor que o de agora: gasta o que falta, para a resposta não vir antes da de um e-mail
   * sem conta. No bcrypt cada custo é o dobro do anterior: de 10 para 12 faltam um 10 e um 11.
   */
  async spendRest(hash: string): Promise<void> {
    if (this.algorithm !== 'bcrypt') return
    const cost = Number(/^\$2[ab]\$(\d+)\$/.exec(hash)?.[1] ?? this.bcryptRounds)
    for (let rest = cost; rest < this.bcryptRounds; rest++) {
      await Bun.password.hash('x', { algorithm: 'bcrypt', cost: rest })
    }
  }

  /**
   * Verifica se o hash precisa ser re-gerado.
   * Útil para migrar de bcrypt → argon2 ou mudar rounds.
   *
   * Uso típico: após login bem-sucedido, verificar e re-hash se necessário.
   */
  needsRehash(hash: string): boolean {
    if (this.algorithm === 'bcrypt') {
      // bcrypt hashes começam com $2b$ ou $2a$
      if (!hash.startsWith('$2b$') && !hash.startsWith('$2a$')) {
        return true // Hash não é bcrypt, precisa migrar
      }
      // Verificar rounds: $2b$10$ → rounds = 10
      const rounds = hash.match(/^\$2[ab]\$(\d+)\$/)?.[1]
      if (rounds !== undefined) {
        const currentRounds = parseInt(rounds, 10)
        return currentRounds !== this.bcryptRounds
      }
      return false
    }

    if (this.algorithm === 'argon2id') {
      return !hash.startsWith('$argon2id$')
    }

    return false
  }

  /** Retorna o algoritmo atual */
  getAlgorithm(): HashAlgorithm {
    return this.algorithm
  }
}

/** Configurado no boot; o mesmo nas Server Actions, que rodam em outra cópia deste módulo. */
const current = processSingleton<{ manager?: HashManager }>('hash', () => ({}))

export function getHashManager(): HashManager {
  return (current.manager ??= new HashManager())
}

export function setHashManager(manager: HashManager): void {
  current.manager = manager
}

/** Atalho para uso direto */
export const Hash = {
  async make(plaintext: string): Promise<string> {
    return getHashManager().make(plaintext)
  },
  async check(plaintext: string, hash: string): Promise<boolean> {
    return getHashManager().check(plaintext, hash)
  },
  async checkNothing(plaintext: string): Promise<void> {
    return getHashManager().checkNothing(plaintext)
  },
  async spendRest(hash: string): Promise<void> {
    return getHashManager().spendRest(hash)
  },
  needsRehash(hash: string): boolean {
    return getHashManager().needsRehash(hash)
  },
}
