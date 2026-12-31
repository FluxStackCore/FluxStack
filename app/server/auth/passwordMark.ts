import { createHash } from 'node:crypto'
import type { Authenticatable } from './contracts'

const digest = (text: string) => createHash('sha256').update(text).digest('hex').slice(0, 32)

/** Muda quando a senha muda. Não é a senha nem o hash dela, que não precisam ir para o storage. */
export const passwordMark = (user: Authenticatable) => digest(`sessão:${user.getAuthPassword()}`)

/** Fica na sessão e no token: se a senha ou o e-mail da conta mudar, os de antes deixam de valer. */
export const accountMark = (user: Authenticatable) =>
  `2:${digest(`conta:${user.getAuthPassword()}\0${user.toJSON().email ?? ''}`)}`

/** A sessão ou o token ainda é da conta como ela está? Os abertos antes da 1.26 só conheciam a senha. */
export const isSameAccount = (mark: unknown, user: Authenticatable): boolean =>
  mark === (typeof mark === 'string' && mark.startsWith('2:') ? accountMark(user) : passwordMark(user))
