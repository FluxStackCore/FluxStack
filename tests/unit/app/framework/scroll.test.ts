// @vitest-environment jsdom
// Rolagem ao abrir a página: F5 e volta de outro site.
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createScrollMemory } from '@core/client/framework/scroll'

const scrollTo = vi.fn()
let grow: () => void
/** Altura da página inteira; a janela do jsdom tem 768. */
let height: number

beforeEach(() => {
  height = 900
  scrollTo.mockReset()
  scrollTo.mockImplementation(({ top }: { top: number }) => at(Math.min(top, height - window.innerHeight)))
  at(0)
  vi.stubGlobal('scrollTo', scrollTo)
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(changed: () => void) {
        grow = changed
      }
      observe() {}
      disconnect() {}
    },
  )
  vi.spyOn(document.documentElement, 'scrollHeight', 'get').mockImplementation(() => height)
  window.sessionStorage.setItem('fluxstack:scroll', JSON.stringify([['aqui', 5000]]))
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})
const at = (y: number) => Object.defineProperty(window, 'scrollY', { value: y, configurable: true })

function open(key: string) {
  const scroll = createScrollMemory()
  scroll.enter(key)
  scroll.resume()
}

it.each([0, 132])('volta para onde a pessoa estava quando o resto da página chega (navegador parou em %i)', (start) => {
  at(start)
  open('aqui')
  height = 8000
  grow()
  expect(window.scrollY).toBe(5000)
})

it('não mexe se a pessoa já rolou, se ela não esteve aqui ou se o navegador já voltou', () => {
  height = 8000
  at(300)
  open('aqui')
  at(5000)
  open('aqui')
  at(0)
  open('outra')
  expect(scrollTo).not.toHaveBeenCalled()
})
