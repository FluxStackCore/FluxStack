// @vitest-environment jsdom
// `static stateVersion`: o estado fica guardado no navegador por até uma hora. Depois de um deploy
// que muda o tipo de um campo, recarregar a página não pode trazê-lo de volta.
import { createElement } from 'react'
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { LiveComponent } from '@fluxstack/live'
import { LiveComponentsProvider, useLiveComponent } from '@fluxstack/live-react'
import { testLive, until, type TestLive } from '@fluxstack/live-client/testing'
import { sleep } from '../../utils/live-server'

/** Versão 1: `tags` guarda um texto. O campo é `null` por padrão nas duas versões. */
class TagsV1 extends LiveComponent<{ tags: string | null }> {
  static componentName = 'Tags'
  static defaultState = { tags: null as string | null }
  static publicActions = ['add'] as const
  add(p: { tag: string }) {
    this.state.tags = this.state.tags ? `${this.state.tags},${p.tag}` : p.tag
  }
}
/** Versão 2: `tags` guarda uma lista. */
class TagsV2 extends LiveComponent<{ tags: string[] | null }> {
  static componentName = 'Tags'
  static defaultState = { tags: null as string[] | null }
  static publicActions = ['add'] as const
  add(p: { tag: string }) {
    this.state.tags = [...(this.state.tags ?? []).filter((tag) => tag !== p.tag), p.tag]
  }
}
class TagsV1Versioned extends TagsV1 {
  static stateVersion = 1
}
class TagsV2Versioned extends TagsV2 {
  static stateVersion = 2
}

const secret = { stateSignature: { secret: 'o-mesmo-segredo-antes-e-depois-do-deploy', renewInterval: 20 } }
let live: TestLive | null = null
/** A tela aberta agora. */
const screenNow = {} as {
  page: ReturnType<typeof useLiveComponent<{ tags: unknown }, { add(p: { tag: string }): Promise<void> }>>
}

const expose = (page: (typeof screenNow)['page']) => {
  screenNow.page = page
}

function TagsView() {
  const page = useLiveComponent<{ tags: unknown }, { add(p: { tag: string }): Promise<void> }>('Tags', { tags: null })
  expose(page)
  return createElement('p', null, `tags: ${JSON.stringify(page.$state.tags)}`)
}

/** Página nova: outro servidor, outra tela, o mesmo localStorage. */
async function openPage(components: (typeof TagsV1 | typeof TagsV2)[]) {
  cleanup()
  await sleep(80) // a conexão fica 50 ms no pool depois do unmount
  await live?.close()
  const server = await testLive({ components, ...secret })
  live = server
  render(
    createElement(LiveComponentsProvider, {
      url: 'ws://app.test/api/live/ws',
      transport: server.transport,
      reconnectInterval: 20,
      children: createElement(TagsView),
    }),
  )
  await until(() => screenNow.page?.$componentId && server.server.registry.getStats().components === 1, 'montar')
}
const shows = (text: string) => until(() => screen.queryByText(`tags: ${text}`), `a tela mostrar ${text}`)

beforeEach(() => localStorage.clear())
afterEach(async () => {
  cleanup()
  await sleep(80)
  await live?.close()
  live = null
})

it('sem stateVersion, como antes: a página recarregada retoma o texto e a action quebra', async () => {
  await openPage([TagsV1])
  await screenNow.page.add({ tag: 'a' })
  await shows('"a"')
  await sleep(80) // dá tempo de a assinatura nova ser guardada

  await openPage([TagsV2])
  await shows('"a"')
  await expect(screenNow.page.add({ tag: 'b' })).rejects.toThrow(/filter is not a function/)
})

it('com stateVersion maior no mesmo deploy: a página recarregada começa do estado inicial e a action funciona', async () => {
  await openPage([TagsV1Versioned])
  await screenNow.page.add({ tag: 'a' })
  await shows('"a"')
  await sleep(80)

  await openPage([TagsV2Versioned])
  await shows('null')
  await screenNow.page.add({ tag: 'b' })
  await shows('["b"]')

  // Recarregar de novo, na mesma versão, retoma normalmente.
  await sleep(80)
  await openPage([TagsV2Versioned])
  await shows('["b"]')
})
