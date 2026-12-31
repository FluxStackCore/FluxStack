import { timingSafeEqual } from 'crypto'
import { appConfig } from '../../config/system/index'

/** Rotas para outros sistemas, com `Authorization: Bearer <token>`. Sem token definido: abertas, menos em produção. */
export function hasServiceToken(
  authorization: string | null | undefined,
  token: string | undefined,
  env: string = appConfig.env,
): boolean {
  if (!token) return env !== 'production'
  const expected = Buffer.from(`Bearer ${token}`)
  const received = Buffer.from(authorization ?? '')
  return expected.length === received.length && timingSafeEqual(expected, received)
}
