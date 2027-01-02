/**
 * Desfazer uma troca de e-mail, pelo link que vai para o endereço antigo: quem descobriu a senha de alguém não leva a
 * conta embora. O link vale mesmo que a senha ou o e-mail tenham mudado de novo, e por isso tem regras próprias:
 * - desfazer uma troca anula os links das trocas que vieram depois dela, ou o invasor usaria o dele em seguida;
 * - o endereço antigo fica reservado enquanto o link vale: ninguém cria outra conta com ele para impedir a volta.
 */
import { randomBytes } from 'node:crypto'
import { KeyedQueue } from '@server/cache/KeyedQueue'
import { processSingleton } from '@core/utils/process-singleton'
import { accountUpdater } from './accounts'
import type { Authenticatable } from './contracts'
import { AuthServerError } from './errors'
import { getAccountLinks } from './index'

/** O prazo também está escrito na mensagem, em ./mail.ts. */
export const UNDO_SECONDS = 7 * 86_400

export interface EmailChange {
  userId: string | number
  /** O endereço de antes, para onde o link vai. */
  email: string
  changedAt: number
  /** Quando a conta foi criada: o SQLite pode dar o id de uma conta apagada à próxima. Falta nos links de antes da 1.29. */
  accountCreatedAt?: string | undefined
}

/** Uma volta já feita: anula as trocas entre a que ela desfez e a hora em que foi feita. */
interface Undone {
  from: number
  until: number
}

const reservedKey = (email: string) => `reserved-email:${email}`
const undoneKey = (userId: string | number) => `undone:${userId}`
const undone = async (userId: string | number) => (await getAccountLinks().get<Undone[]>(undoneKey(userId))) ?? []

export const reserveEmail = ({ email, userId }: Pick<EmailChange, 'email' | 'userId'>) =>
  getAccountLinks().set(reservedKey(email), String(userId), UNDO_SECONDS)

/** O endereço foi de outra conta há pouco, e ela ainda pode voltar para ele. */
export async function isEmailReserved(email: string, userId?: string | number): Promise<boolean> {
  const owner = await getAccountLinks().get<string>(reservedKey(email))
  return owner !== null && owner !== String(userId)
}

/** Nenhuma troca anterior a esta foi desfeita depois dela. */
export async function canUndo({ userId, changedAt }: EmailChange): Promise<boolean> {
  return !(await undone(userId)).some(({ from, until }) => from < changedAt && changedAt <= until)
}

const isSameOwner = ({ accountCreatedAt }: EmailChange, user: Authenticatable) =>
  accountCreatedAt === undefined || accountCreatedAt === user.toJSON().createdAt

const ATTEMPTS = 3
const queue = processSingleton('email-undo', () => new KeyedQueue())

/**
 * Volta o e-mail e põe uma senha que ninguém sabe: as sessões caem, e a pessoa cria outra em seguida. Null se a troca não
 * pode mais ser desfeita. E-mail que já é de outra conta: `AuthValidationError`. `take`: gasta o link.
 */
export function undoChange(change: EmailChange, take: () => Promise<boolean>): Promise<Authenticatable | null> {
  const { userId, email, changedAt } = change
  return queue.run(String(userId), async () => {
    if (!(await canUndo(change)) || !(await take())) return null
    const past = [...(await undone(userId)), { from: changedAt, until: Date.now() }]
    await getAccountLinks().set(undoneKey(userId), past, UNDO_SECONDS)
    // Se a conta mudar enquanto isto roda, a volta vale por cima: lê de novo.
    for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
      const user = await accountUpdater().retrieveById(userId)
      // Conferido depois de ler a conta: outro servidor pode ter desfeito uma troca anterior.
      if (!user || !isSameOwner(change, user) || !(await canUndo(change))) return null
      const password = randomBytes(32).toString('base64url')
      if (await accountUpdater().updateAccount(user, { email, emailVerified: true, password })) {
        await getAccountLinks().delete(reservedKey(email))
        return accountUpdater().retrieveById(userId)
      }
    }
    throw new AuthServerError('A conta não parou de mudar: a troca de e-mail não foi desfeita')
  })
}
