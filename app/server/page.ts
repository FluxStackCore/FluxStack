/**
 * O que usar numa página montada para cada pessoa, com `export const cache = false`.
 *
 *   export const cache = false
 *   export default async function Conta() {
 *     const user = await currentUser()
 *     if (!user) redirect('/entrar')
 *     return <h1>Olá, {user.toJSON().name}</h1>
 *   }
 *
 * Guia: https://github.com/FluxStackCore/FluxStack/blob/main/LLMD/resources/page-cache.md
 */
export { pageRequest, type PageRequest } from '@core/plugins/built-in/rsc/action-context'
export { currentUser } from './auth/action'

import { getLiveServer } from '@core/server/live/live-server'
import { currentScope, shorterTtl } from '@core/plugins/built-in/rsc/scope'

/** Por quanto tempo (s) o HTML guardado pode ficar atrás do estado do componente. */
const LIVE_STATE_MAX_AGE = 1

/**
 * O estado atual de um Live Component `singleton`, para o primeiro HTML da página: sem JavaScript
 * e antes de conectar, a tela já mostra o valor de agora em vez do `defaultState`.
 *
 *   export default async function PollPage() {
 *     return <LivePage title="Café ou chá?"><Poll initial={await liveState(LivePoll)} /></LivePage>
 *   }
 *   // live/Poll.tsx
 *   const poll = Live.use(LivePoll, { initialState: initial })
 *
 * A página que chama `liveState` fica no cache por no máximo 1 segundo; quem conecta recebe o
 * estado do momento. Só para singleton que qualquer visitante pode montar: o estado de um
 * componente comum é de uma conexão, e o de um componente com login não pode ir para um HTML
 * que é igual para todos.
 *
 * **Limite:** só há o que ler enquanto alguém está conectado. O singleton é destruído quando a
 * última conexão sai, e aí a função devolve o `defaultState`. Para estado que o `onMount` busca no
 * banco, leia o dado na página e passe em `initialState` (ver "Live Components" no guia).
 * No build não há servidor Live: a página pronta sai com o `defaultState`.
 */
export async function liveState<State extends object>(component: {
  componentName: string
  defaultState: State
}): Promise<State> {
  const scope = currentScope()
  if (scope) scope.ttl = shorterTtl(scope.ttl, LIVE_STATE_MAX_AGE)
  const state = await getLiveServer()?.registry.publicSingletonState(component.componentName)
  // O que o componente declara e o `defaultState` não traz não vai para a página.
  return { ...component.defaultState, ...(state as Partial<State> | null | undefined) }
}
