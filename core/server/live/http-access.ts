import { timingSafeEqual } from 'crypto'
import { appConfig, pluginsConfig } from '@config'

/** Quem pode falar com as salas por HTTP e ver as estatísticas. Regras em `liveApiToken`. */
export function canUseLiveApi(
  authorization: string | null | undefined,
  { token, env } = { token: pluginsConfig.liveApiToken, env: appConfig.env },
): boolean {
  if (!token) return env !== 'production'
  const expected = Buffer.from(`Bearer ${token}`)
  const received = Buffer.from(authorization ?? '')
  return expected.length === received.length && timingSafeEqual(expected, received)
}
