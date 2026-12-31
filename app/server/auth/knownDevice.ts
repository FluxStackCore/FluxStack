/**
 * O navegador em que a pessoa já entrou na conta, com a senha de agora. Um estranho que erra centenas de vezes fecha a conta,
 * ou o endereço que divide com outras pessoas, para navegadores desconhecidos: a dona continua entrando pelo dela.
 *
 * O cookie não dá acesso a nada: só livra desses dois tetos, e só naquela conta. O limite por conta e endereço vale também
 * para ele. Trocar a senha ou o e-mail o invalida.
 */
import { createHash, randomBytes } from 'node:crypto'
import { sessionConfig } from '@config/system/session.config'
import type { Authenticatable, Guard, RequestContext, UserProvider } from './contracts'
import { getKnownDevices } from './index'
import { accountMark } from './passwordMark'

export const DEVICE_COOKIE = 'fluxstack_device'
const SECONDS = 90 * 86_400
const TOKEN = /^[\w-]{43}$/

const digest = (text: string) => createHash('sha256').update(text).digest('hex')
const keyOf = (email: string, device: string) => `device:${digest(`${email}\0${device}`)}`

function deviceOf(context: RequestContext): string | null {
  const value = context.cookie[DEVICE_COOKIE]?.value ?? ''
  return TOKEN.test(value) ? value : null
}

/** Só olha a conta se o cookie já valeu para este e-mail: para os outros, o tempo não diz se ela existe. */
export async function isKnownDevice(context: RequestContext, provider: UserProvider, email: string): Promise<boolean> {
  const device = deviceOf(context)
  const mark = device && (await getKnownDevices().get<string>(keyOf(email, device)))
  if (!mark) return false
  const user = await provider.retrieveByCredentials({ email })
  // A senha mudou depois: quem entrou com a antiga podia ser outra pessoa.
  return user !== null && mark === accountMark(user)
}

/** A pessoa provou que a conta é dela neste navegador: entrou, ou abriu o link que foi para o e-mail. */
export async function rememberDevice(context: RequestContext, user: Authenticatable): Promise<void> {
  const { email } = user.toJSON()
  if (!email) return
  const device = deviceOf(context) ?? randomBytes(32).toString('base64url')
  await getKnownDevices().set(keyOf(email, device), accountMark(user), SECONDS)
  const { secure, sameSite, path, domain } = sessionConfig
  context.setCookie(DEVICE_COOKIE, device, {
    maxAge: SECONDS,
    httpOnly: true,
    secure,
    sameSite,
    path,
    ...(domain && { domain }),
  })
}

/** Quem pede, e onde a sessão dele é gravada. */
export interface Visitor {
  guard: Guard
  context: RequestContext
}

/** Abre a sessão (ou o token) de `user`, e o navegador fica conhecido. */
export async function enter({ guard, context }: Visitor, user: Authenticatable): Promise<void> {
  await guard.login(user)
  await rememberVisitor({ guard, context }, user)
}

/**
 * O token vai por header, sem cookie: gravar um faria o cliente da API precisar do token CSRF. Sem `instanceof`: nas Server
 * Actions, a classe do guard é a de outra cópia do módulo.
 */
export async function rememberVisitor({ guard, context }: Visitor, user: Authenticatable): Promise<void> {
  if ('sessionId' in guard) await rememberDevice(context, user)
}
