/**
 * "Esqueci a senha" e confirmação de e-mail, sem depender de quem chama: as rotas `/api/auth/*` e as Server Actions
 * passam por aqui. O que a mensagem diz e por onde ela sai estão em ./mail.ts.
 *
 * O link leva um código de uso único. Aqui fica só o hash dele, com o que a conta era na hora do pedido: se a senha ou o
 * e-mail mudar antes, por qualquer caminho, o link deixa de valer.
 */
import { createHash, randomBytes } from 'node:crypto'
import { authConfig } from '@config/system/auth.config'
import { defineJob } from '@core/server/jobs'
import { reportError } from '@core/server/monitoring'
import { serverLog } from '@core/utils/server-log'
import {
  ACCOUNT_LIMITS,
  accountsProvider,
  accountUpdater,
  assertNewPassword,
  canUpdateAccounts,
  normalizeEmail,
} from './accounts'
import type { AccountChanges, Authenticatable } from './contracts'
import { AuthServerError, AuthValidationError, MailUnavailableError } from './errors'
import { getAccountLinks, getRateLimiter } from './index'
import { accountChanged } from './live'
import { mailer, messages, pages } from './mail'
import { passwordMark } from './passwordMark'
import { mailProblem, siteAddress } from './siteAddress'

type LinkKind = 'reset' | 'verify'

/** O prazo também está escrito nas mensagens, em ./mail.ts. */
const LINK_SECONDS: Record<LinkKind, number> = { reset: 3600, verify: 86_400 }
/** Pedidos aceitos de um IP para cada um que um endereço pode receber. */
const REQUESTS_PER_EMAIL = 10

interface AccountLink {
  kind: LinkKind
  userId: string | number
  /** O e-mail que o link prova. Numa troca, é o novo. */
  email: string
  /** Como a conta era no pedido. */
  from: string
  mark: string
}

/** Só o endereço ou o id: o código do link nasce na hora do envio, e nunca vai para a fila. */
type AskedLink = { kind: 'reset'; email: string } | (AccountLink & { kind: 'verify' })
type AccountEmail = AskedLink | { kind: 'changed'; email: string }

export type EmailRequest = { ok: true } | { ok: false /** Segundos até poder pedir de novo. */; retryAfter: number }

export type Verification =
  | { ok: true; email: string }
  /** `taken`: outra conta ficou com esse e-mail. */
  | { ok: false; reason: 'invalid' | 'taken' }

// ===== Pedir =====

/** Manda o link para trocar a senha. Responde igual, e no mesmo tempo, exista a conta ou não. */
export async function requestPasswordReset(typed: string, ip: string): Promise<EmailRequest> {
  assertReady()
  const email = normalizeEmail(typed)
  if (email.length > ACCOUNT_LIMITS.email) return { ok: true }
  return request({ kind: 'reset', email }, ip)
}

/** Manda o link que confirma o e-mail da conta. Com `newEmail`, a troca só acontece quando ele for confirmado. */
export async function requestEmailVerification(
  user: Authenticatable,
  ip: string,
  newEmail?: string,
): Promise<EmailRequest> {
  assertReady()
  const from = user.toJSON().email
  if (!from) throw new AuthServerError('A conta não tem e-mail')
  const email = newEmail === undefined ? from : normalizeEmail(newEmail)
  if (email.length > ACCOUNT_LIMITS.email) {
    throw new AuthValidationError(`email: at most ${ACCOUNT_LIMITS.email} characters`, 'email')
  }
  return request({ kind: 'verify', userId: user.getAuthId(), email, from, mark: passwordMark(user) }, ip)
}

/** Dá para mandar e-mail daqui? Para o que é opcional, como a confirmação logo depois do cadastro. */
export const canSendEmails = (): boolean => mailProblem() === null && canUpdateAccounts(accountsProvider())

/**
 * Avisa que a senha foi trocada: se não foi a pessoa, ela fica sabendo. Só com `mailer`. A senha já mudou, então nada daqui
 * pode fazer a troca parecer que falhou.
 */
export async function notifyPasswordChanged(user: Authenticatable): Promise<void> {
  const { email } = user.toJSON()
  if (!email || !mailer || !canSendEmails()) return
  try {
    // Sem teto, trocar a própria senha sem parar encheria a caixa de quem é dono do e-mail, que pode ser outra pessoa.
    if ((await getRateLimiter().hit(`mail|changed|${email}`, 3600)) > authConfig.rateLimit.emailsPerHour) return
    await accountEmail.enqueue({ kind: 'changed', email })
  } catch (error) {
    reportError(error, { source: 'job', name: 'account-email' })
  }
}

/** A falta de configuração aparece igual para qualquer e-mail, antes de olhar as contas. */
function assertReady(): void {
  const problem = mailProblem()
  if (problem) throw new MailUnavailableError(`Este site não consegue enviar e-mail: ${problem}`)
  accountUpdater()
}

async function request(payload: AccountEmail, ip: string): Promise<EmailRequest> {
  const { emailsPerHour } = authConfig.rateLimit
  // Primeiro o IP: quem passou do limite não gasta a cota de outra pessoa.
  for (const [key, max] of [
    [`mail-requests|${ip}`, emailsPerHour * REQUESTS_PER_EMAIL],
    [`mail|${payload.kind}|${payload.email}`, emailsPerHour],
  ] as const) {
    if ((await getRateLimiter().hit(key, 3600)) > max) {
      return { ok: false, retryAfter: await getRateLimiter().availableIn(key) }
    }
  }
  await accountEmail.enqueue(payload)
  return { ok: true }
}

// ===== Enviar =====

const accountEmail = defineJob({
  name: 'account-email',
  run: async (payload: AccountEmail) => {
    if (payload.kind === 'changed') {
      assertReady()
      await mailer?.({ ...messages.changed(`${siteAddress()}${pages.forgot}`), to: payload.email })
      return
    }
    const link = await linkFor(payload)
    if (link) await send(link)
  },
})

async function linkFor(payload: AskedLink): Promise<AccountLink | null> {
  if (payload.kind === 'verify') return (await accountOf(payload)) && payload
  const user = await accountUpdater().retrieveByCredentials({ email: payload.email })
  if (!user) return null
  return { ...payload, userId: user.getAuthId(), from: payload.email, mark: passwordMark(user) }
}

async function send(link: AccountLink): Promise<void> {
  // De novo: a tarefa pode ter ficado na fila de quando a configuração era outra.
  assertReady()
  const { kind, email } = link
  const token = randomBytes(32).toString('base64url')
  const key = keyOf(kind, token)
  const url = `${siteAddress()}${pages[kind]}?token=${token}`
  await getAccountLinks().set(key, link, LINK_SECONDS[kind])
  try {
    const message = { ...messages[kind](url), to: email }
    // Só chega aqui sem `mailer` fora de produção: ver mailProblem().
    if (mailer) await mailer(message)
    else
      serverLog.info(`E-mail para ${email} (sem \`mailer\` em app/server/auth/mail.ts): ${message.subject}\n  ${url}`)
  } catch (error) {
    await getAccountLinks().delete(key)
    throw error
  }
}

// ===== Usar o link =====

/** O link ainda serve? Para a página dizer que venceu antes de a pessoa digitar a senha. Não o gasta. */
export async function linkWorks(kind: LinkKind, token: string): Promise<boolean> {
  const link = await find(kind, token)
  return link !== null && (await accountOf(link)) !== null
}

/** Troca a senha e encerra as sessões da pessoa em todos os aparelhos. `false`: o link venceu ou já foi usado. */
export async function resetPassword(token: string, password: string): Promise<boolean> {
  assertNewPassword(password)
  // Quem abriu o link recebe mensagens nesse endereço: o e-mail fica confirmado também.
  const user = await redeem('reset', token, () => ({ password, emailVerified: true }))
  if (user) await notifyPasswordChanged(user)
  return user !== null
}

/** Confirma o e-mail da conta e, se era uma troca, passa a valer o novo. */
export async function verifyEmail(token: string): Promise<Verification> {
  try {
    const user = await redeem('verify', token, ({ email }) => ({ email, emailVerified: true }))
    return user ? { ok: true, email: String(user.toJSON().email) } : { ok: false, reason: 'invalid' }
  } catch (error) {
    if (error instanceof AuthValidationError) return { ok: false, reason: 'taken' }
    throw error
  }
}

/** Gasta o link, muda a conta e a devolve como ficou. Null se ele não vale mais. */
async function redeem(
  kind: LinkKind,
  token: string,
  changes: (link: AccountLink) => AccountChanges,
): Promise<Authenticatable | null> {
  const link = await find(kind, token)
  // Apaga antes de usar: de dois pedidos juntos com o mesmo código, só um recebe `true`.
  if (!link || !(await getAccountLinks().delete(keyOf(kind, token)))) return null
  const user = await accountUpdater().retrieveById(link.userId)
  if (!user || !unchanged(user, link) || !(await accountUpdater().updateAccount(user, changes(link)))) return null
  await accountChanged(link.userId)
  return accountUpdater().retrieveById(link.userId)
}

const keyOf = (kind: LinkKind, token: string) => `${kind}:${createHash('sha256').update(token).digest('hex')}`

async function find(kind: LinkKind, token: string): Promise<AccountLink | null> {
  const link = await getAccountLinks().get<AccountLink>(keyOf(kind, token))
  return link?.kind === kind ? link : null
}

/** A conta do link, se ele ainda serve para ela. */
async function accountOf(link: AccountLink): Promise<Authenticatable | null> {
  const user = await accountUpdater().retrieveById(link.userId)
  return user && unchanged(user, link) ? user : null
}

/** A senha e o e-mail ainda são os do pedido. */
const unchanged = (user: Authenticatable, { from, mark }: AccountLink) =>
  user.toJSON().email === from && passwordMark(user) === mark
