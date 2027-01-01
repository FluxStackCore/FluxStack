// @vitest-environment jsdom
// Pré-carregamento: quando busca, quando não busca, e o reaproveitamento pela navegação.
import { createElement as h, type ComponentProps } from 'react'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PrefetchCache } from '@core/client/framework/prefetch'
import { RscLink } from '@core/client/framework/RscLink'
import type { Loaded } from '@core/client/framework/router'

const page = (name: string): Loaded => ({ payload: { root: name } })

describe('PrefetchCache', () => {
  it('une pedidos repetidos e entrega uma vez só', async () => {
    const load = vi.fn(async (url: string) => page(url))
    const cache = new PrefetchCache(load)
    cache.add('/a.rsc')
    cache.add('/a.rsc')
    expect(load).toHaveBeenCalledOnce()
    expect(await cache.take('/a.rsc')).toEqual(page('/a.rsc'))
    expect(cache.take('/a.rsc')).toBeUndefined()
  })

  it('vence, tem limite e esquece falhas', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      const cache = new PrefetchCache(async (url) => {
        if (url === '/ruim') throw new Error('rede')
        return page(url)
      })
      cache.add('/a')
      vi.setSystemTime(Date.now() + 31_000)
      expect(cache.take('/a')).toBeUndefined()
      for (let i = 0; i < 21; i++) cache.add(`/${i}`)
      expect(cache.take('/0')).toBeUndefined()
      expect(cache.take('/20')).toBeDefined()
      cache.add('/ruim')
      await Promise.resolve()
      await Promise.resolve()
      expect(cache.take('/ruim')).toBeUndefined()
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('RscLink', () => {
  const prefetch = vi.fn()
  const wait = () => new Promise((resolve) => setTimeout(resolve, 80))
  const link = (props: Omit<Partial<ComponentProps<typeof RscLink>>, 'children'> = {}) => {
    render(h(RscLink, { href: '/blog?p=2', ...props, children: 'link' }))
    return screen.getByText('link')
  }
  const connection = (value: object | undefined) =>
    Object.defineProperty(navigator, 'connection', { value, configurable: true })

  beforeEach(() => {
    prefetch.mockClear()
    window.history.replaceState(null, '', '/')
    window.__rscRouter = {
      navigate: vi.fn(),
      refresh: vi.fn(),
      prefetch,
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
  })
  afterEach(() => {
    cleanup()
    connection(undefined)
    delete window.__rscRouter
  })

  it('busca ao pousar o mouse, focar e tocar', async () => {
    const a = link()
    fireEvent.mouseEnter(a)
    await wait()
    expect(prefetch).toHaveBeenCalledWith(new URL('/blog?p=2', window.location.href))
    fireEvent.focus(a)
    fireEvent.touchStart(a)
    expect(prefetch).toHaveBeenCalledTimes(3)
  })

  it('mouse que só passa por cima não busca', async () => {
    const a = link()
    fireEvent.mouseEnter(a)
    fireEvent.mouseLeave(a)
    await wait()
    expect(prefetch).not.toHaveBeenCalled()
  })

  it.each([
    ['prefetch={false}', { prefetch: false }],
    ['external', { external: true }],
    ['outro site', { href: 'https://exemplo.com/' }],
    ['API', { href: '/api/users' }],
    ['arquivo', { href: '/manual.pdf' }],
    ['a própria página', { href: '/#fim' }],
  ])('não busca: %s', (_name, props) => {
    fireEvent.focus(link(props))
    expect(prefetch).not.toHaveBeenCalled()
  })

  it.each([{ saveData: true }, { effectiveType: 'slow-2g' }])('respeita economia de dados: %o', (value) => {
    connection(value)
    fireEvent.focus(link())
    expect(prefetch).not.toHaveBeenCalled()
  })
})
