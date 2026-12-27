// @vitest-environment jsdom
// Roteador do navegador: ordem das respostas, URL, histórico, rolagem e recarga.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createRouter, type Loaded } from '@client/src/framework/router'
import { browserLoad, navigate, prefetch, refresh, toRscUrl } from '@client/src/framework/navigation'

const requests = new Map<string, { answer: (result: Loaded) => void; fail: () => void; signal: AbortSignal | undefined }>()
let screen: string
let ahead: string[]
let settleAhead: { answer: (result: Loaded) => void; reject: (error: Error) => void }
const page = (name: string): Loaded => ({ payload: { root: name } })
const flush = () => new Promise((resolve) => setTimeout(resolve, 5))
const here = () => window.location.pathname + window.location.search + window.location.hash
const reply = async (url: string, result: Loaded = page(url)) => { requests.get(url)!.answer(result); await flush() }
const goBack = async () => { window.history.back(); await flush(); await flush() }

let listeners: [string, EventListenerOrEventListenerObject][]

beforeEach(() => {
  requests.clear()
  ahead = []
  window.history.pushState(null, '', '/inicio')
  screen = 'inicial'
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
  for (const name of ['assign', 'replace', 'reload'] as const) vi.spyOn(browserLoad, name).mockImplementation(() => {})
  listeners = []
  const add = window.addEventListener.bind(window)
  vi.spyOn(window, 'addEventListener').mockImplementation((type: string, fn: EventListenerOrEventListenerObject) => {
    listeners.push([type, fn])
    add(type, fn)
  })
  window.__rscRouter = createRouter({
    initial: { root: 'inicial' },
    load: (url, signal) => new Promise((answer, reject) => {
      requests.set(url, { answer, fail: () => reject(new Error('rede')), signal })
    }),
    loadAhead: (url) => { ahead.push(url); return new Promise((answer, reject) => { settleAhead = { answer, reject } }) },
    show: (payload, onCommit) => { screen = String(payload.root); onCommit() },
  })
})
afterEach(() => {
  listeners.forEach(([type, fn]) => window.removeEventListener(type, fn))
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('endereço do payload', () => {
  it.each([
    ['/', '/.rsc'], ['/blog/', '/blog.rsc'], ['/blog?p=2#fim', '/blog.rsc?p=2'],
  ])('%s → %s', (href, expected) => {
    expect(toRscUrl(new URL(href, 'http://x'))).toBe(expected)
  })
})

describe('navegação', () => {
  it('troca a URL só quando a página aparece', async () => {
    navigate('/a?x=1#fim')
    expect(here()).toBe('/inicio')
    await reply('/a.rsc?x=1')
    expect(here()).toBe('/a?x=1#fim')
  })

  it('resposta antiga não sobrescreve a mais nova', async () => {
    navigate('/lenta'); navigate('/rapida')
    expect(requests.get('/lenta.rsc')!.signal!.aborted).toBe(true)
    await reply('/rapida.rsc')
    await reply('/lenta.rsc')
    expect([screen, here()]).toEqual(['/rapida.rsc', '/rapida'])
  })

  it('voltar busca com a query e não cria entrada nova', async () => {
    navigate('/lista?p=2'); await reply('/lista.rsc?p=2')
    navigate('/outra'); await reply('/outra.rsc')
    const { length } = window.history
    await goBack()
    await reply('/lista.rsc?p=2', page('lista de novo'))
    expect([screen, here(), window.history.length]).toEqual(['lista de novo', '/lista?p=2', length])
  })

  it('voltar enquanto outra página carrega cancela a outra', async () => {
    navigate('/a'); await reply('/a.rsc')
    navigate('/b')
    await goBack()
    await reply('/b.rsc')
    await reply('/inicio.rsc')
    expect([screen, here()]).toEqual(['/inicio.rsc', '/inicio'])
  })

  it('mudar só o hash não busca nada', async () => {
    window.history.pushState(null, '', '/inicio#x')
    await goBack()
    expect(requests.size).toBe(0)
  })

  it('fetch que falha cai no carregamento normal', async () => {
    navigate('/a?x=1'); requests.get('/a.rsc?x=1')!.fail(); await flush()
    expect(browserLoad.assign).toHaveBeenCalledWith('http://localhost:3000/a?x=1')
    refresh(); requests.get('/inicio.rsc')!.fail(); await flush()
    expect(browserLoad.reload).toHaveBeenCalledOnce()
  })

  it('outro site e endereços que não são páginas abrem normalmente', () => {
    for (const href of ['https://exemplo.com/', '/api/users', '/swagger', '/arquivo.pdf']) navigate(href)
    expect(requests.size).toBe(0)
    expect(browserLoad.assign).toHaveBeenCalledTimes(4)
  })
})

describe('redirect', () => {
  it('segue até a página final com uma entrada só no histórico', async () => {
    const { length } = window.history
    navigate('/velho')
    await reply('/velho.rsc', { redirect: '/novo?de=velho#x' })
    await reply('/novo.rsc?de=velho')
    expect([here(), window.history.length]).toEqual(['/novo?de=velho#x', length + 1])
  })

  it('para outro site: carregamento normal', async () => {
    navigate('/sai'); await reply('/sai.rsc', { redirect: 'https://exemplo.com/x' })
    expect(browserLoad.assign).toHaveBeenCalledWith('https://exemplo.com/x')
  })

  it('laço termina no carregamento normal', async () => {
    navigate('/a')
    for (let i = 0; i < 30 && !vi.mocked(browserLoad.assign).mock.calls.length; i++) {
      await reply(i % 2 ? '/b.rsc' : '/a.rsc', { redirect: i % 2 ? '/a' : '/b' })
    }
    expect(browserLoad.assign).toHaveBeenCalledOnce()
  })
})

describe('refresh', () => {
  it('troca o conteúdo sem mexer no histórico nem na rolagem', async () => {
    const { length } = window.history
    refresh(); await reply('/inicio.rsc', page('novo'))
    expect([screen, here(), window.history.length]).toEqual(['novo', '/inicio', length])
    expect(window.scrollTo).not.toHaveBeenCalled()
  })

  it('durante uma navegação, recomeça a navegação', async () => {
    navigate('/a'); refresh(); await reply('/a.rsc')
    expect(here()).toBe('/a')
  })
})

describe('pré-carregamento', () => {
  it('a navegação usa o que já foi (ou está sendo) buscado', async () => {
    prefetch('/a'); prefetch('/a'); navigate('/a')
    settleAhead.answer(page('adiantada')); await flush()
    expect([ahead, requests.size, screen, here()]).toEqual([['/a.rsc'], 0, 'adiantada', '/a'])
  })

  it('se ele falhou, a navegação busca de novo', async () => {
    prefetch('/a'); navigate('/a'); settleAhead.reject(new Error('rede')); await flush()
    await reply('/a.rsc')
    expect(here()).toBe('/a')
  })

  it('refresh() descarta o que foi buscado antes', async () => {
    prefetch('/a'); settleAhead.answer(page('velha')); refresh(); await reply('/inicio.rsc')
    navigate('/a'); await flush(); await reply('/a.rsc')
    expect(screen).toBe('/a.rsc')
  })
})
