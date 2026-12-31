// @vitest-environment jsdom
// Modo SPA: uma página que quebra mostra a tela de erro no lugar dela, e o menu continua levando às outras (#82).
import { createElement } from 'react'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { AppLayout } from '@client/src/components/AppLayout'

// O ícone do cabeçalho muda de cor por um Blob, que o jsdom não lê.
beforeEach(() => {
  vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:icone')
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

let broken = true
function Page() {
  if (broken) throw new Error('quebrou')
  return createElement('h1', null, 'consertada')
}
const open = () =>
  render(
    createElement(
      MemoryRouter,
      { initialEntries: ['/quebrada'] },
      createElement(
        Routes,
        null,
        createElement(
          Route,
          { element: createElement(AppLayout) },
          createElement(Route, { path: '/quebrada', element: createElement(Page) }),
          createElement(Route, { path: '*', element: createElement('h1', null, 'outra página') }),
        ),
      ),
    ),
  )

it('o menu continua na tela, e abrir outra página tira o erro', () => {
  broken = true
  vi.spyOn(console, 'error').mockImplementation(() => {})
  open()
  expect(screen.getByRole('heading', { name: 'Algo deu errado' })).toBeTruthy()
  const link = document.querySelector<HTMLAnchorElement>('header a[href="/"]')
  expect(link).toBeTruthy()
  fireEvent.click(link!)
  expect(screen.getByRole('heading', { name: 'outra página' })).toBeTruthy()
})

it('"Tentar de novo" mostra a página, se o motivo passou', () => {
  broken = true
  vi.spyOn(console, 'error').mockImplementation(() => {})
  open()
  broken = false
  fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }))
  expect(screen.getByRole('heading', { name: 'consertada' })).toBeTruthy()
})
