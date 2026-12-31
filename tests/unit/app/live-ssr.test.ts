// Live.use() no HTML do servidor: estado inicial, sem conexão e sem navegador.
import { StrictMode, createElement, type ComponentType } from 'react'
import { renderToString } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { Live, LiveComponentsProvider } from '@fluxstack/live-react'
import { AuthDemo } from '@client/src/live/AuthDemo'
import { CounterDemo } from '@client/src/live/CounterDemo'
import { FormDemo } from '@client/src/live/FormDemo'
import { PingPongDemo } from '@client/src/live/PingPongDemo'
import { RoomChatDemo } from '@client/src/live/RoomChatDemo'
import { SharedCounterDemo } from '@client/src/live/SharedCounterDemo'

class Item {
  static componentName = 'Item'
  static defaultState = { id: 0, note: 'padrão' }
}

function ItemView() {
  const item = Live.use(Item, { initialState: { id: 7 } })
  return createElement(
    'p',
    null,
    [item.$state.id, item.$state.note, item.$status, item.$connected, item.$ready, item.$componentId].join('|'),
  )
}

const html = (view: ComponentType, transport = vi.fn()) =>
  renderToString(
    createElement(
      StrictMode,
      null,
      createElement(LiveComponentsProvider, { transport, children: createElement(view) }),
    ),
  )

it('mostra defaultState + initialState, desconectado, sem abrir conexão', async () => {
  expect(typeof window).toBe('undefined')
  const transport = vi.fn()
  const out = html(ItemView, transport)
  await new Promise((r) => setTimeout(r, 20))
  expect(out).toContain('7|padrão|connecting|false|false|')
  expect(transport).not.toHaveBeenCalled()
})

it('funciona também sem Provider no servidor', () => {
  expect(renderToString(createElement(ItemView))).toContain('7|padrão|connecting')
})

// O HTML vai para o cache e é servido a todos: nada sorteado nem de um usuário.
it.each([
  ['auth', AuthDemo, 'Autentique a conexão Live'],
  ['counter', CounterDemo, 'Sala isolada'],
  ['form', FormDemo, 'Formulário de contato'],
  ['ping-pong', PingPongDemo, 'Medidor de latência'],
  ['room-chat', RoomChatDemo, 'Engenharia'],
  ['shared-counter', SharedCounterDemo, 'Contador compartilhado'],
])('%s: conteúdo real e sempre o mesmo HTML', (_name, view, text) => {
  const first = html(view)
  expect(first).toContain(text)
  for (let i = 0; i < 5; i++) expect(html(view)).toBe(first)
})

it('o painel protegido não mostra os usuários antes de montar', () => {
  expect(html(AuthDemo)).not.toContain('Alice')
})

it('auth: o HTML de produção não traz o campo nem os nomes dos tokens', () => {
  vi.stubEnv('DEV', false)
  try {
    const out = html(AuthDemo)
    expect(out).toContain('Autentique a conexão Live')
    expect(out).toContain('só valem em desenvolvimento')
    expect(out).not.toContain('-token')
    expect(out).not.toContain('<input')
    expect(html(AuthDemo)).toBe(out)
  } finally {
    vi.unstubAllEnvs()
  }
})
