// @vitest-environment jsdom
// Um deploy com a tela Live aberta: a conexão cai e volta, e a aba continua com o JavaScript de antes.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { createElement, useSyncExternalStore, type ReactNode } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

let connected = false
const listeners = new Set<() => void>()
const setConnected = (value: boolean) =>
  act(async () => {
    connected = value
    for (const notify of listeners) notify()
    await new Promise((resolve) => setTimeout(resolve))
  })
vi.mock('@fluxstack/live-react', () => ({
  LiveComponentsProvider: ({ children }: { children?: ReactNode }) => children,
  useLiveComponents: () => ({
    authenticate: async () => true,
    connected: useSyncExternalStore(
      (notify) => {
        listeners.add(notify)
        return () => listeners.delete(notify)
      },
      () => connected,
    ),
  }),
}))

let status: number
let asked: string[]
beforeEach(() => {
  vi.resetModules()
  connected = false
  status = 200
  asked = []
  vi.stubEnv('DEV', false)
  vi.stubGlobal('fetch', async (address: string, init?: RequestInit) => {
    if (init?.method === 'HEAD') asked.push(address)
    return new Response(null, { status })
  })
})
afterEach(() => {
  cleanup()
  document.body.innerHTML = ''
  listeners.clear()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

const notice = () => document.querySelector('[role=alert]')?.textContent ?? null

async function openLivePage() {
  const { reloadWhenOutdated } = await import('@core/client/framework/version')
  reloadWhenOutdated() // o que o arquivo de entrada faz, nos dois modos
  const { LiveConnection } = await import('@core/client/framework/LiveConnection')
  render(createElement(LiveConnection, null, createElement('input', { 'aria-label': 'nota' })))
  await vi.waitFor(() => expect(listeners.size).toBeGreaterThan(0))
}

it('voltou com outra versão no ar: oferece recarregar, sem mexer no que foi digitado', async () => {
  await openLivePage()
  const field = screen.getByLabelText<HTMLInputElement>('nota')
  fireEvent.change(field, { target: { value: 'pela metade' } })
  await setConnected(true)
  expect(asked).toEqual([]) // a primeira conexão não é uma volta

  await setConnected(false)
  status = 404
  await setConnected(true)
  expect(asked).toHaveLength(1)
  expect(notice()).toContain('O site foi atualizado')
  expect(screen.getByLabelText<HTMLInputElement>('nota').value).toBe('pela metade')
})

it('voltou na mesma versão, ou sem resposta: nenhum aviso', async () => {
  await openLivePage()
  for (const answer of [200, 503]) {
    await setConnected(true)
    await setConnected(false)
    status = answer
    await setConnected(true)
  }
  expect(asked).toHaveLength(2)
  expect(notice()).toBeNull()
})

it('a tela que quebrou com o estado novo pede para recarregar; em erro comum, tenta de novo', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  let broken = true
  const Fragile = () => {
    if (broken) throw new Error('filter.toLowerCase is not a function')
    return 'tudo certo'
  }
  const { reloadWhenOutdated } = await import('@core/client/framework/version')
  reloadWhenOutdated()
  const { LiveErrorBoundary } = await import('@client/src/components/LiveErrorBoundary')
  const show = () => render(createElement(LiveErrorBoundary, null, createElement(Fragile)))

  status = 404
  show()
  await screen.findByRole('button', { name: 'Recarregar' })
  expect(screen.getByRole('heading').textContent).toBe('O site foi atualizado')
  cleanup()

  status = 200
  show()
  await act(async () => {})
  broken = false
  fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }))
  expect(document.body.textContent).toContain('tudo certo')
})
