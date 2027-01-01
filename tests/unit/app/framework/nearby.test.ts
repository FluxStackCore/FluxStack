// @vitest-environment jsdom
// Páginas dos links que estão na tela: poucas por vez, sem insistir, e só enquanto valem.
import { createElement as h } from 'react'
import { cleanup, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NearbyPages, type OpenPage } from '@core/client/framework/nearby'
import { RscLink } from '@core/client/framework/RscLink'

const open: OpenPage = async () => ({ payload: { root: 'página' } })
const settled = () => new Promise((resolve) => setTimeout(resolve, 0))

describe('NearbyPages', () => {
  it('duas por vez, dez por página visitada, e o limite recomeça na próxima', async () => {
    let running = 0
    let most = 0
    const fetchCopy = vi.fn(async () => {
      most = Math.max(most, ++running)
      await settled()
      running--
      return open
    })
    const near = new NearbyPages(fetchCopy)
    for (let i = 0; i < 200; i++) near.set(`/${i}.rsc`, true)
    await vi.waitFor(() => expect(fetchCopy).toHaveBeenCalledTimes(10))
    await settled()
    expect([most, fetchCopy.mock.calls.length]).toEqual([2, 10])
    near.newView()
    await vi.waitFor(() => expect(fetchCopy).toHaveBeenCalledTimes(20))
  })

  it('link que saiu da tela antes da vez não é pedido; sem cópia no servidor, não insiste', async () => {
    const fetchCopy = vi.fn(async (url: string) => (url === '/pessoal.rsc' ? null : open))
    const near = new NearbyPages(fetchCopy)
    for (const url of ['/a.rsc', '/pessoal.rsc', '/c.rsc']) near.set(url, true)
    near.set('/c.rsc', false)
    await settled()
    near.set('/pessoal.rsc', true)
    await settled()
    expect(fetchCopy.mock.calls).toEqual([['/a.rsc'], ['/pessoal.rsc']])
    expect(near.take('/pessoal.rsc')).toBeUndefined()
    expect(near.take('/a.rsc')).toBe(open)
    expect(near.take('/a.rsc')).toBeUndefined()
  })

  it('vence, e `clear` descarta também o que está chegando', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      const near = new NearbyPages(async () => open)
      near.set('/a.rsc', true)
      await settled()
      vi.setSystemTime(Date.now() + 121_000)
      expect(near.take('/a.rsc')).toBeUndefined()
      near.set('/b.rsc', true)
      near.clear()
      await settled()
      expect(near.take('/b.rsc')).toBeUndefined()
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('RscLink na tela', () => {
  const nearby = vi.fn()
  let show: (visible: boolean) => void
  const later = () => new Promise((resolve) => setTimeout(resolve, 350))

  beforeEach(() => {
    vi.stubEnv('PROD', true)
    nearby.mockClear()
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        constructor(private readonly tell: (entries: object[]) => void) {}
        observe(target: Element) {
          show = (isIntersecting) => this.tell([{ target, isIntersecting }])
        }
        unobserve() {}
      },
    )
    show = () => {}
    window.__rscRouter = {
      navigate: vi.fn(),
      refresh: vi.fn(),
      forget: vi.fn(),
      prefetch: vi.fn(),
      nearby,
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
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
    delete window.__rscRouter
  })
  const link = (props: { href?: string; prefetch?: boolean } = {}) =>
    render(h(RscLink, { href: '/blog', ...props, children: 'link' }))

  it('avisa quando o link fica na tela, não quando só passa', async () => {
    link()
    show(true)
    show(false)
    await later()
    expect(nearby.mock.calls.filter(([, visible]) => visible)).toEqual([])
    show(true)
    await later()
    expect(nearby).toHaveBeenLastCalledWith(new URL('/blog', window.location.href), true)
  })

  it.each([
    ['prefetch={false}', { prefetch: false }],
    ['página com query', { href: '/blog?p=2' }],
  ])('não busca: %s', async (_name, props) => {
    link(props)
    show(true)
    await later()
    expect(nearby).not.toHaveBeenCalled()
  })
})
