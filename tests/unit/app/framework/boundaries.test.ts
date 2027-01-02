// @vitest-environment jsdom
// Barreiras do client: cada uma trata só o que é seu, e uma página nova limpa o erro.
import { createElement as h, type ReactNode } from 'react'
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { AddressProvider } from '@core/client/framework/address'
import { DefaultErrorPage, ErrorBoundary, NotFoundBoundary, RedirectBoundary } from '@core/client/framework/boundaries'
import { notFoundError, redirect } from '@core/client/framework/control-flow'
import type { ErrorPageProps } from '@core/client/framework/route-table'

const ErrorPage = ({ error }: ErrorPageProps) => h('p', null, `erro: ${error.message} ${error.digest ?? ''}`)
const Throw = ({ error }: { error: () => unknown }): ReactNode => {
  throw error()
}
const tree = (child: ReactNode, serverError?: { message: string; digest?: string }) =>
  h(
    RedirectBoundary,
    { fallback: 'indo' },
    h(NotFoundBoundary, { fallback: 'sumiu' }, h(ErrorBoundary, { ErrorPage, serverError }, child)),
  )

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  delete window.__rscRouter
})

it('erro comum fica no _error; notFound() passa direto por ele', () => {
  const view = render(tree(h(Throw, { error: () => new Error('x') })))
  expect(screen.getByText(/erro: x/)).toBeTruthy()
  view.unmount()
  expect(render(tree(h(Throw, { error: notFoundError }))).container.textContent).toBe('sumiu')
})

it('erro já tratado no servidor aparece direto e some quando chega página nova', () => {
  const view = render(tree(null, { message: 'falhou', digest: 'abc' }))
  expect(view.container.textContent).toBe('erro: falhou abc')
  view.rerender(tree('página boa'))
  expect(view.container.textContent).toBe('página boa')
})

it('a tela de erro que vem com o framework sai no idioma da página, e em produção não conta o que falhou', () => {
  vi.stubEnv('DEV', false)
  const text = (lang: string) => {
    const broken = h(Throw, { error: () => Object.assign(new Error('senha do banco'), { digest: 'abc' }) })
    const children = h(ErrorBoundary, { ErrorPage: DefaultErrorPage }, broken)
    return render(h(AddressProvider, { pathname: '/', params: {}, lang, children })).container.textContent
  }
  expect(text('pt-BR')).toBe('Algo deu erradoNão foi possível montar esta página.Código: abcTentar de novo')
  expect(text('en')).toBe('Something went wrongThis page could not be built.Code: abcTry again')
  vi.unstubAllEnvs()
})

it('redirect() tardio navega substituindo a entrada atual', () => {
  const navigate = vi.fn()
  window.__rscRouter = {
    navigate,
    refresh: vi.fn(),
    prefetch: vi.fn(),
    nearby: vi.fn(),
    forget: vi.fn(),
    act: vi.fn(),
    loginChanged: vi.fn(),
    subscribe: () => () => {},
    opening: () => null,
    view: () => 0,
    parts: async () => ({ login: '', parts: {} }),
    missingPart() {},
    renewParts() {},
  }
  const view = render(
    tree(
      h(Throw, {
        error: () => {
          try {
            redirect('/novo')
          } catch (e) {
            return e
          }
        },
      }),
    ),
  )
  expect(view.container.textContent).toBe('indo')
  expect(navigate).toHaveBeenCalledWith(new URL('http://localhost:3000/novo'), { replace: true, redirect: true })
})
