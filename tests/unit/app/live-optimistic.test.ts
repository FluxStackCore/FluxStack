// @vitest-environment jsdom
// A receita de atualização otimista do guia (`useOptimistic` do React sobre `Live.use`): a tela
// mostra o palpite na hora, fica com o valor do servidor quando a action termina e volta atrás
// quando ela é recusada. Este teste mantém a receita funcionando.
import { createElement, startTransition, useOptimistic } from 'react'
import { act, cleanup, render } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
import { LiveComponent, LiveError } from '@fluxstack/live'
import { LiveComponentsProvider, useLiveComponent } from '@fluxstack/live/react'
import { testLive, until, type TestComponent, type TestLive } from '@fluxstack/live/client/testing'
import { sleep } from '../../utils/live-server'

class Poll extends LiveComponent<{ coffee: number }> {
  static componentName = 'Poll'
  static singleton = true
  static defaultState = { coffee: 0 }
  static publicActions = ['voteCoffee', 'voteClosed', 'addTen'] as const
  /** Lenta, e muda o estado antes de devolver: é a regra da receita. */
  async voteCoffee() {
    await sleep(60)
    this.state.coffee++
  }
  async voteClosed() {
    await sleep(60)
    throw new LiveError('ACTION_FAILED', 'A votação fechou')
  }
  addTen() {
    this.state.coffee += 10
  }
}

let live: TestLive
/** O que apareceu na tela, em ordem, sem repetições seguidas. */
let seen: number[] = []
let failed: string | null = null
/** A tela aberta agora: se já montou e como votar nela. */
const view = { mounted: false, vote: (_action: 'voteCoffee' | 'voteClosed'): Promise<void> => Promise.resolve() }

const expose = (mounted: boolean, vote: typeof view.vote) => {
  view.mounted = mounted
  view.vote = vote
}

function PollView() {
  const poll = useLiveComponent<{ coffee: number }, { voteCoffee(): Promise<void>; voteClosed(): Promise<void> }>(
    'Poll',
    { coffee: 0 },
  )
  // O palpite diz o valor que a tela deve mostrar; não soma em cima do que chegar.
  const [coffee, show] = useOptimistic(poll.$state.coffee, (_: number, next: number) => next)
  if (seen.at(-1) !== coffee) seen.push(coffee)
  expose(
    !!poll.$componentId,
    (action) =>
      new Promise((done) => {
        startTransition(async () => {
          show(poll.$state.coffee + 1)
          try {
            await poll[action]()
          } catch (error) {
            failed = error instanceof Error ? error.message : String(error)
          }
          done()
        })
      }),
  )
  return createElement('p', null, `Coffee: ${coffee}`)
}

async function open(): Promise<TestComponent<{ coffee: number }>> {
  seen = []
  failed = null
  view.mounted = false
  live = await testLive({ components: [Poll] })
  // Outra pessoa, já na enquete: o singleton existe antes de a tela abrir.
  const other = await (await live.connect()).mount(Poll)
  render(
    createElement(LiveComponentsProvider, {
      url: 'ws://app.test/api/live/ws',
      transport: live.transport,
      children: createElement(PollView),
    }),
  )
  await until(() => view.mounted, 'a tela montar')
  await act(() => sleep(30))
  return other
}
afterEach(async () => {
  cleanup()
  await sleep(80)
  await live.close()
})

it('aceita: a tela mostra 1 na hora e continua em 1', async () => {
  await open()
  await act(() => view.vote('voteCoffee'))
  await act(() => sleep(30))
  expect(seen).toEqual([0, 1])
})

it('recusada pelo servidor: a tela mostra 1 e volta para 0', async () => {
  await open()
  await act(() => view.vote('voteClosed'))
  await act(() => sleep(30))
  expect(seen).toEqual([0, 1, 0])
  expect(failed).toBe('A votação fechou')
})

it('outra pessoa soma 10 no meio: a tela mostra 1 e depois 11, sem passar por 2 nem 12', async () => {
  const other = await open()
  await act(async () => {
    const voting = view.vote('voteCoffee')
    await sleep(20)
    await other.call('addTen')
    await voting
  })
  await act(() => sleep(30))
  expect(seen).toEqual([0, 1, 11])
})
