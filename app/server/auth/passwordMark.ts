import { createHash } from 'node:crypto'
import type { Authenticatable } from './contracts'

/**
 * Fica na sessão e no token, e muda quando a senha muda: os de antes deixam de valer. Não é a senha nem o hash
 * dela, que não precisam ir para o storage.
 */
export const passwordMark = (user: Authenticatable) =>
  createHash('sha256').update(`sessão:${user.getAuthPassword()}`).digest('hex').slice(0, 32)
