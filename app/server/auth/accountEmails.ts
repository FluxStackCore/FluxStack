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
import { limitAddress } from '@core/utils/client-ip'
import { serverLog } from '@core/utils/server-log'
import {
  ACCOUNT_LIMITS,
  accountsProvider,
  accountUpdater,
  assertNewPassword,
  canUpdateAccounts,
  normalizeEmail,
  welcomeOwner,
} from './accounts'
import type { AccountChanges, Authenticatable, RequestContext } from './contracts'
import { canUndo, isEmailReserved, reserveEmail, undoChange, UNDO_SECONDS, type EmailChange } from './emailUndo'
import { AuthServerError, AuthValidationError, MailUnavailableError } from './errors'
import { getAccountLinks, getRateLimiter } from './index'
import { enter, type Visitor } from './knownDevice'
import { accountChanged } from './live'
import { mailer, messages, pages } from './mail'
import { passwordMark } from './passwordMark'
import { mailProblem, siteAddress } from './siteAddress'

type LinkKind = 'reset' | 'verify' | 'undo'

/** O prazo também está escrito nas mensagens, em ./mail.ts. */
const LINK_SECONDS = { reset: 3600, verify: 86_400 }
/** Pedidos aceitos de um IP para cada um que um endereço pode receber. */
const REQUESTS_PER_EMAIL = 10

interface AccountLink {
  kind: 'reset' | 'verify'
  userId: string | number
  /** O e-mail que o link prova. Numa troca, é o novo. */
  email: string
  /** Como a conta era no pedido. */
  from: string
  mark: string
}

/** Só o endereço ou o id: o código do link nasce na hora do envio, e nunca vai para a fila. */
type AskedLink = ({ kind: 'reset'; email: string } | (AccountLink & { kind: 'verify' })) & {
  /** O pedido tem o prazo do link: uma tarefa que falhou e voltou no dia seguinte não manda mais nada. */
  askedAt: number
}
type UndoLink = EmailChange & { kind: 'undo' }
/** Avisos sem código nenhum. `newEmail`: mascarado. */
type Notice = { kind: 'changed'; email: string } | { kind: 'moved'; email: string; newEmail: string }
type AccountEmail = AskedLink | UndoLink | Notice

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
  const request = { kind: 'reset' as const, email, askedAt: Date.now() }
  // Ao estourar a cota do endereço, a resposta é a de sempre: um estranho pode tê-la gasto, e a dona já tem as mensagens.
  const quota = await emailQuota(ip, [`mail|reset|${email}`])
  if (quota.over === 'ip') return { ok: false, retryAfter: quota.retryAfter }
  if (!quota.over) await accountEmail.enqueue(request)
  return { ok: true }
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
    throw new AuthValidationError(`email: no máximo ${ACCOUNT_LIMITS.email} caracteres`, 'email')
  }
  const userId = user.getAuthId()
  // Cada um com a sua: quem pede a troca para o endereço de outra pessoa não gasta a confirmação dela.
  const keys = email === from ? [`mail|confirm|${userId}`] : [`mail|move|${userId}`, `mail|move-to|${email}`]
  const quota = await emailQuota(ip, keys)
  if (quota.over) return { ok: false, retryAfter: quota.retryAfter }
  await accountEmail.enqueue({ kind: 'verify', userId, email, from, mark: passwordMark(user), askedAt: Date.now() })
  return { ok: true }
}

/** Dá para mandar e-mail daqui? Para o que é opcional, como a confirmação logo depois do cadastro. */
export const canSendEmails = (): boolean => mailProblem() === null && canUpdateAccounts(accountsProvider())

/**
 * Avisa que a senha foi trocada: se não foi a pessoa, ela fica sabendo. Só com `mailer`. A senha já mudou, então nada daqui
 * pode fazer a troca parecer que falhou.
 */
export async function notifyPasswordChanged(user: Authenticatable): Promise<void> {
  const { email } = user.toJSON()
  if (email) await notify({ kind: 'changed', email })
}

/** Um aviso do que já aconteceu: se não puder sair, o que aconteceu continua valendo. */
async function notify(payload: UndoLink | Notice): Promise<void> {
  if (!canSendEmails() || (payload.kind !== 'undo' && !mailer)) return
  try {
    // Sem teto, mudar a própria conta sem parar encheria a caixa de quem é dono do e-mail, que pode ser outra pessoa.
    const key = `mail|${payload.kind}|${payload.email}`
    if ((await getRateLimiter().hit(key, 3600)) > authConfig.rateLimit.emailsPerHour) return
    await accountEmail.enqueue(payload)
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

type Quota = { over?: undefined } | { over: 'ip' | 'email'; retryAfter: number }

/** Conta o pedido em cada chave. Primeiro o IP: quem passou do limite não gasta a cota de outra pessoa. */
async function emailQuota(ip: string, keys: string[]): Promise<Quota> {
  const limiter = getRateLimiter()
  const { emailsPerHour } = authConfig.rateLimit
  const ipKey = `mail-requests|${limitAddress(ip)}`
  if ((await limiter.hit(ipKey, 3600)) > emailsPerHour * REQUESTS_PER_EMAIL) {
    return { over: 'ip', retryAfter: await limiter.availableIn(ipKey) }
  }
  for (const key of keys) {
    if ((await limiter.hit(key, 3600)) > emailsPerHour)
      return { over: 'email', retryAfter: await limiter.availableIn(key) }
  }
  return {}
}

// ===== Enviar =====

const accountEmail = defineJob({
  name: 'account-email',
  run: async (payload: AccountEmail) => {
    if (payload.kind === 'changed' || payload.kind === 'moved') {
      assertReady()
      const message =
        payload.kind === 'moved'
          ? messages.moved(payload.newEmail)
          : messages.changed(`${siteAddress()}${pages.forgot}`)
      await mailer?.({ ...message, to: payload.email })
      return
    }
    if (payload.kind === 'undo') {
      const left = Math.floor(UNDO_SECONDS - (Date.now() - payload.changedAt) / 1000)
      if (left > 0 && (await canUndo(payload))) await send(payload, left)
      return
    }
    if (Date.now() - payload.askedAt > LINK_SECONDS[payload.kind] * 1000) return
    const link = await linkFor(payload)
    if (link) await send(link, LINK_SECONDS[link.kind])
  },
})

async function linkFor(payload: AskedLink): Promise<AccountLink | null> {
  if (payload.kind === 'verify') return (await accountOf(payload)) && payload
  const user = await accountUpdater().retrieveByCredentials({ email: payload.email })
  if (!user) return null
  return { ...payload, userId: user.getAuthId(), from: payload.email, mark: passwordMark(user) }
}

async function send(link: AccountLink | UndoLink, seconds: number): Promise<void> {
  // De novo: a tarefa pode ter ficado na fila de quando a configuração era outra.
  assertReady()
  const { kind, email } = link
  const token = await issue(link, seconds)
  const url = `${siteAddress()}${pages[kind]}?token=${token}`
  try {
    const message = { ...messages[kind](url), to: email }
    // Só chega aqui sem `mailer` fora de produção: ver mailProblem().
    if (mailer) await mailer(message)
    else
      serverLog.info(`E-mail para ${email} (sem \`mailer\` em app/server/auth/mail.ts): ${message.subject}\n  ${url}`)
  } catch (error) {
    await take(kind, token)
    throw error
  }
}

async function issue(link: AccountLink | UndoLink, seconds: number): Promise<string> {
  const token = randomBytes(32).toString('base64url')
  await getAccountLinks().set(keyOf(link.kind, token), link, seconds)
  return token
}

// ===== Usar o link =====

/** O link ainda serve? Para a página dizer que venceu antes de a pessoa digitar a senha. Não o gasta. */
export async function linkWorks(kind: LinkKind, token: string): Promise<boolean> {
  if (kind === 'undo') {
    const change = await find(kind, token)
    return change !== null && (await canUndo(change))
  }
  const link = await find(kind, token)
  return link !== null && (await accountOf(link)) !== null
}

/**
 * Troca a senha e encerra as sessões da pessoa em todos os aparelhos. `false`: o link venceu ou já foi usado. Com `context`,
 * quem trocou entra deste navegador mesmo que um estranho tenha gasto as tentativas da conta.
 */
export async function resetPassword(token: string, password: string, context?: RequestContext): Promise<boolean> {
  assertNewPassword(password)
  // Quem abriu o link recebe mensagens nesse endereço: o e-mail fica confirmado também.
  const user = await redeem('reset', token, () => ({ password, emailVerified: true }))
  if (!user) return false
  if (context) await welcomeOwner(context, user)
  await notifyPasswordChanged(user)
  return true
}

/**
 * Confirma o e-mail da conta e, se era uma troca, passa a valer o novo: o endereço antigo é avisado, e as sessões da
 * pessoa caem. Fica a de `visitor`, se quem abriu o link está logado nessa conta.
 */
export async function verifyEmail(token: string, visitor?: Visitor): Promise<Verification> {
  const asked = await find('verify', token)
  if (!asked) return { ok: false, reason: 'invalid' }
  const { userId, email, from } = asked
  const moves = email !== from
  if (moves && (await isEmailReserved(email, userId))) return { ok: false, reason: 'taken' }
  // Antes de mudar: depois, a sessão dela já não vale.
  const isHere = moves && String(await visitor?.guard.id()) === String(userId)
  // O endereço antigo só pode desfazer se era mesmo da pessoa. Um que ela errou no cadastro é de um desconhecido.
  const canReturn = moves && (await accountOf(asked))?.isEmailVerified?.() === true
  if (canReturn) await reserveEmail({ email: from, userId })
  try {
    // A hora vem antes da mudança: quem desfizer uma troca anterior no meio do caminho alcança também esta.
    const changedAt = Date.now()
    const user = await redeem('verify', token, () => ({ email, emailVerified: true }))
    if (!user) return { ok: false, reason: 'invalid' }
    if (isHere && visitor) await enter(visitor, user)
    if (canReturn)
      await notify({ kind: 'undo', userId, email: from, changedAt, accountCreatedAt: user.toJSON().createdAt })
    else if (moves) await notify({ kind: 'moved', email: from, newEmail: masked(email) })
    return { ok: true, email }
  } catch (error) {
    if (error instanceof AuthValidationError) return { ok: false, reason: 'taken' }
    throw error
  }
}

/** `nova@exemplo.com.br` → `n***@e***.br`: a dona reconhece o que digitou, e um desconhecido não fica sabendo. */
function masked(email: string): string {
  const [user = '', domain = ''] = email.split('@')
  return `${user.slice(0, 1)}***@${domain.slice(0, 1)}***${domain.slice(domain.lastIndexOf('.'))}`
}

export type Undoing =
  /** `resetToken`: o código para criar a senha nova, como o do link de "esqueci a senha". */
  { ok: true; resetToken: string } | { ok: false; reason: 'invalid' | 'taken' }

/** O e-mail da conta volta a ser o de antes da troca, e quem estava nela sai. Ver ./emailUndo.ts. */
export async function undoEmailChange(token: string): Promise<Undoing> {
  const change = await find('undo', token)
  if (!change) return { ok: false, reason: 'invalid' }
  try {
    const user = await undoChange(change, () => take('undo', token))
    if (!user) return { ok: false, reason: 'invalid' }
    await accountChanged(change.userId)
    const { userId, email } = change
    const link: AccountLink = { kind: 'reset', userId, email, from: email, mark: passwordMark(user) }
    return { ok: true, resetToken: await issue(link, LINK_SECONDS.reset) }
  } catch (error) {
    if (error instanceof AuthValidationError) return { ok: false, reason: 'taken' }
    throw error
  }
}

/** Gasta o link, muda a conta e a devolve como ficou. Null se ele não vale mais. */
async function redeem(
  kind: AccountLink['kind'],
  token: string,
  changes: () => AccountChanges,
): Promise<Authenticatable | null> {
  const link = await find(kind, token)
  if (!link || !(await take(kind, token))) return null
  const user = await accountUpdater().retrieveById(link.userId)
  if (!user || !unchanged(user, link) || !(await accountUpdater().updateAccount(user, changes()))) return null
  await accountChanged(link.userId)
  return accountUpdater().retrieveById(link.userId)
}

const keyOf = (kind: LinkKind, token: string) => `${kind}:${createHash('sha256').update(token).digest('hex')}`

/** Apaga antes de usar: de dois pedidos juntos com o mesmo código, só um recebe `true`. */
const take = (kind: LinkKind, token: string): Promise<boolean> => getAccountLinks().delete(keyOf(kind, token))

async function find(kind: 'undo', token: string): Promise<UndoLink | null>
async function find(kind: AccountLink['kind'], token: string): Promise<AccountLink | null>
async function find(kind: LinkKind, token: string): Promise<AccountLink | UndoLink | null> {
  const link = await getAccountLinks().get<AccountLink | UndoLink>(keyOf(kind, token))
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
