/**
 * O navegador em que a pessoa já entrou na conta. Quem erra a senha de alguém centenas de vezes fecha a conta para
 * navegadores desconhecidos, e não para a dona: ela continua entrando pelo dela.
 *
 * O cookie não dá acesso a nada: só livra do teto por conta. O limite por conta e endereço vale também para ele.
 */
import { createHash, randomBytes } from 'node:crypto'
import { sessionConfig } from '@config/system/session.config'
import type { RequestContext } from './contracts'
import { getKnownDevices } from './index'

export const DEVICE_COOKIE = 'fluxstack_device'
const SECONDS = 90 * 86_400
const TOKEN = /^[\w-]{43}$/

const digest = (text: string) => createHash('sha256').update(text).digest('hex')
const keyOf = (email: string, device: string) => `device:${digest(`${email}\0${device}`)}`

function deviceOf(context: RequestContext): string | null {
  const value = context.cookie[DEVICE_COOKIE]?.value ?? ''
  return TOKEN.test(value) ? value : null
}

export async function isKnownDevice(context: RequestContext, email: string): Promise<boolean> {
  const device = deviceOf(context)
  return device !== null && (await getKnownDevices().has(keyOf(email, device)))
}

/** A pessoa provou que a conta é dela neste navegador: entrou, ou abriu o link que foi para o e-mail. */
export async function rememberDevice(context: RequestContext, email: string): Promise<void> {
  const device = deviceOf(context) ?? randomBytes(32).toString('base64url')
  await getKnownDevices().set(keyOf(email, device), 1, SECONDS)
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
