import type { LiveServer } from '@fluxstack/live'
import { processSingleton } from '@core/plugins/built-in/rsc/scope'

/** As Server Actions rodam em outra cópia dos módulos do servidor: a referência fica no processo. */
const current = processSingleton<{ server: LiveServer | null }>('live-server', () => ({ server: null }))

export const setLiveServer = (server: LiveServer): void => {
  current.server = server
}

/** O servidor dos Live Components, de qualquer lugar: rotas, Server Actions, tarefas. `null` antes de ligar. */
export const getLiveServer = (): LiveServer | null => current.server
