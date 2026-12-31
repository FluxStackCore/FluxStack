import { appConfig, pluginsConfig } from '@config'
import { hasServiceToken } from '@core/server/http/service-token'

/** Quem pode falar com as salas por HTTP e ver as estatísticas. Regras em `liveApiToken`. */
export const canUseLiveApi = (
  authorization: string | null | undefined,
  { token, env } = { token: pluginsConfig.liveApiToken, env: appConfig.env },
): boolean => hasServiceToken(authorization, token, env)
