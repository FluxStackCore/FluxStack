// @vitest-environment jsdom
// Roteador do navegador: ordem das respostas, URL, histórico, rolagem e recarga.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createRouter, NoAnswer, type ActionReply, type Loaded } from '@core/client/framework/router'
import { browserLoad, navigate, prefetch, refresh, toPartsUrl, toRscUrl } from '@core/client/framework/navigation'

const onOutdated = vi.fn()
const onForget = vi.fn()
const onNoAnswer = vi.fn()
const requests = new Map<
  string,
  { answer: (result: Loaded) => void; fail: (error?: Error) => void; signal: AbortSignal | undefined }
>()
let screen: string
let shownSearch: string
let ahead: string[]
/** Pedidos das partes pessoais: endereço e se eram as do HTML. */
let partRequests: [string, boolean][]
/** A marca do login para quem o servidor monta as partes. */
let partsFor: string
/** Páginas que o servidor tem guardadas. */
const copies = new Set<string>()
let settleAhead: { answer: (result: Loaded) => void; reject: (error: Error) => void }
const page = (name: string): Loaded => ({ payload: { root: name } })
const flush = () => new Promise((resolve) => setTimeout(resolve, 5))
const here = () => window.location.pathname + window.location.search + window.location.hash
const reply = async (url: string, result: Loaded = page(url)) => {
  requests.get(url)!.answer(result)
  await flush()
}
const goBack = async () => {
  window.history.back()
  await flush()
  await flush()
}

let listeners: [string, EventListenerOrEventListenerObject][]

beforeEach(() => {
  requests.clear()
  onOutdated.mockClear()
  onForget.mockClear()
  onNoAnswer.mockClear()
  ahead = []
  partRequests = []
  partsFor = ''
  copies.clear()
  window.history.pushState(null, '', '/inicio')
  screen = 'inicial'
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  )
  for (const name of ['assign', 'replace', 'reload'] as const) vi.spyOn(browserLoad, name).mockImplementation(() => {})
  listeners = []
  const add = window.addEventListener.bind(window)
  vi.spyOn(window, 'addEventListener').mockImplementation((type: string, fn: EventListenerOrEventListenerObject) => {
    listeners.push([type, fn])
    add(type, fn)
  })
  window.__rscRouter = createRouter({
    initial: { root: 'inicial' },
    onOutdated,
    onForget,
    onNoAnswer,
    load: (url, signal) =>
      new Promise((answer, reject) => {
        requests.set(url, { answer, fail: (error = new Error('rede')) => reject(error), signal })
      }),
    loadParts: async (url, embedded) => {
      partRequests.push([url, embedded])
      return { login: partsFor, parts: { cart: `carrinho ${partRequests.length}` } }
    },
    loadCopy: async (url) => (copies.has(url) ? async () => ({ payload: { root: `cópia de ${url}` } }) : null),
    loadAhead: (url) => {
      ahead.push(url)
      return new Promise((answer, reject) => {
        settleAhead = { answer, reject }
      })
    },
    show: (payload, search, onCommit) => {
      shownSearch = search
      screen = String(payload.root)
      onCommit()
    },
  })
})
afterEach(() => {
  listeners.forEach(([type, fn]) => window.removeEventListener(type, fn))
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('endereço do payload', () => {
  it.each([
    ['/', '/.rsc'],
    ['/blog/', '/blog.rsc'],
    ['/blog?p=2#fim', '/blog.rsc?p=2'],
  ])('%s → %s', (href, expected) => {
    expect(toRscUrl(new URL(href, 'http://x'))).toBe(expected)
  })
})

describe('para onde a pessoa vai', () => {
  it('avisa quando a navegação começa e quando a página chega', async () => {
    const seen: (string | undefined)[] = []
    const stop = window.__rscRouter?.subscribe(() => seen.push(window.__rscRouter?.opening()?.href))
    navigate('/a')
    await flush()
    expect(seen.at(-1)).toBe('/a')
    await reply('/a.rsc')
    expect(seen.at(-1)).toBeUndefined()
    stop?.()
    const count = seen.length
    navigate('/b')
    expect(seen).toHaveLength(count)
  })

  it('atualizar a mesma página não conta como navegação', () => {
    refresh()
    expect(window.__rscRouter?.opening()).toBeNull()
  })

  it('o link clicado continua marcado num redirect, e deixa de estar quando a pessoa desiste', async () => {
    const link = document.createElement('a')
    const opening = () => window.__rscRouter?.opening()
    navigate('/velha', { link })
    await reply('/velha.rsc', { redirect: '/nova' })
    expect(opening()).toEqual({ href: '/velha', link })
    navigate('/outra')
    expect(opening()).toEqual({ href: '/outra' })
    await reply('/outra.rsc')
    navigate('/lenta', { link })
    window.dispatchEvent(new PopStateEvent('popstate')) // voltou só um #
    expect(opening()).toBeNull()
  })
})

describe('navegação', () => {
  it('`scroll: false` mantém a altura, também depois de um redirect', async () => {
    navigate('/a?ordem=preco', { scroll: false })
    await reply('/a.rsc?ordem=preco', { redirect: '/b?ordem=preco' })
    await reply('/b.rsc?ordem=preco')
    expect([here(), shownSearch]).toEqual(['/b?ordem=preco', '?ordem=preco'])
    expect(window.scrollTo).not.toHaveBeenCalled()
    navigate('/c')
    await reply('/c.rsc')
    expect(window.scrollTo).toHaveBeenCalledTimes(1)
  })

  it('troca a URL só quando a página aparece', async () => {
    navigate('/a?x=1#fim')
    expect(here()).toBe('/inicio')
    await reply('/a.rsc?x=1')
    expect(here()).toBe('/a?x=1#fim')
  })

  it('resposta antiga não sobrescreve a mais nova', async () => {
    navigate('/lenta')
    navigate('/rapida')
    expect(requests.get('/lenta.rsc')!.signal!.aborted).toBe(true)
    await reply('/rapida.rsc')
    await reply('/lenta.rsc')
    expect([screen, here()]).toEqual(['/rapida.rsc', '/rapida'])
  })

  it('voltar busca com a query e não cria entrada nova', async () => {
    navigate('/lista?p=2')
    await reply('/lista.rsc?p=2')
    navigate('/outra')
    await reply('/outra.rsc')
    const { length } = window.history
    await goBack()
    await reply('/lista.rsc?p=2', page('lista de novo'))
    expect([screen, here(), window.history.length]).toEqual(['lista de novo', '/lista?p=2', length])
  })

  it('voltar enquanto outra página carrega cancela a outra', async () => {
    navigate('/a')
    await reply('/a.rsc')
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
    navigate('/a?x=1')
    requests.get('/a.rsc?x=1')!.fail()
    await flush()
    expect(browserLoad.assign).toHaveBeenCalledWith('http://localhost:3000/a?x=1')
    refresh()
    requests.get('/inicio.rsc')!.fail()
    await flush()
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
    navigate('/sai')
    await reply('/sai.rsc', { redirect: 'https://exemplo.com/x' })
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
    refresh()
    await reply('/inicio.rsc', page('novo'))
    expect([screen, here(), window.history.length]).toEqual(['novo', '/inicio', length])
    expect(window.scrollTo).not.toHaveBeenCalled()
  })

  it('sem rede, fica na tela e avisa: recarregar perderia o que a pessoa digitou', async () => {
    refresh()
    requests.get('/inicio.rsc')!.fail(new NoAnswer())
    await flush()
    expect(onNoAnswer).toHaveBeenCalledOnce()
    expect(browserLoad.reload).not.toHaveBeenCalled()
    refresh()
    await reply('/inicio.rsc', page('de volta'))
    expect(screen).toBe('de volta')
  })

  it('resposta que não é página, e navegação sem rede, recarregam como sempre', async () => {
    refresh()
    requests.get('/inicio.rsc')!.fail()
    await flush()
    expect(browserLoad.reload).toHaveBeenCalledOnce()
    navigate('/a')
    requests.get('/a.rsc')!.fail(new NoAnswer())
    await flush()
    expect(browserLoad.assign).toHaveBeenCalledOnce()
    expect(onNoAnswer).not.toHaveBeenCalled()
  })

  it('durante uma navegação, recomeça a navegação', async () => {
    navigate('/a')
    refresh()
    await reply('/a.rsc')
    expect(here()).toBe('/a')
  })
})

describe('pré-carregamento', () => {
  it('depois de refresh() ou de uma gravação, o navegador não reaproveita o que guardou', async () => {
    navigate('/a')
    await reply('/a.rsc')
    expect(onForget).not.toHaveBeenCalled()
    refresh()
    expect(onForget).toHaveBeenCalledOnce()
    window.__rscRouter!.forget()
    expect(onForget).toHaveBeenCalledTimes(2)
  })

  it('a navegação usa o que já foi (ou está sendo) buscado', async () => {
    prefetch('/a')
    prefetch('/a')
    navigate('/a')
    settleAhead.answer(page('adiantada'))
    await flush()
    expect([ahead, requests.size, screen, here()]).toEqual([['/a.rsc'], 0, 'adiantada', '/a'])
  })

  it('usa a cópia da página cujo link estava na tela, até alguém entrar ou sair', async () => {
    copies.add('/a.rsc').add('/b.rsc')
    const near = (path: string) => window.__rscRouter?.nearby(new URL(path, window.location.href), true)
    near('/a')
    near('/b')
    await flush()
    navigate('/a')
    await flush()
    expect([requests.size, screen, here()]).toEqual([0, 'cópia de /a.rsc', '/a'])
    window.__rscRouter?.loginChanged()
    navigate('/b')
    await flush()
    expect([...requests.keys()]).toEqual(['/b.rsc'])
  })

  it('se ele falhou, a navegação busca de novo', async () => {
    prefetch('/a')
    navigate('/a')
    settleAhead.reject(new Error('rede'))
    await flush()
    await reply('/a.rsc')
    expect(here()).toBe('/a')
  })

  it('refresh() descarta o que foi buscado antes', async () => {
    prefetch('/a')
    settleAhead.answer(page('velha'))
    refresh()
    await reply('/inicio.rsc')
    navigate('/a')
    await flush()
    await reply('/a.rsc')
    expect(screen).toBe('/a.rsc')
  })
})

describe('partes pessoais', () => {
  const router = () => window.__rscRouter!

  it.each([
    ['/', '/.parts.rsc'],
    ['/loja/', '/loja.parts.rsc'],
    ['/loja?cor=azul#fim', '/loja.parts.rsc?cor=azul'],
  ])('endereço próprio: %s → %s', (href, expected) => {
    expect(toPartsUrl(new URL(href, 'http://x'))).toBe(expected)
  })

  it('na página que veio no HTML, usa as que vieram nele, e um pedido só para a página inteira', async () => {
    const [first, second] = await Promise.all([router().parts(), router().parts()])
    expect(first).toBe(second)
    expect(partRequests).toEqual([['/inicio.parts.rsc', true]])
  })

  it('cada página mostrada pede as dela, com a busca, depois de estar na tela', async () => {
    const seen: number[] = []
    router().subscribe(() => seen.push(router().view()))
    navigate('/loja?cor=azul')
    expect(router().view()).toBe(0)
    await reply('/loja.rsc?cor=azul')
    expect(router().view()).toBe(1)
    expect(seen.at(-1)).toBe(1)
    await router().parts()
    expect(partRequests).toEqual([['/loja.parts.rsc?cor=azul', false]])
  })

  it('alguém entrou ou saiu, ou gravou pela API: pede de novo, sem buscar a página', async () => {
    await router().parts()
    router().loginChanged()
    await router().parts()
    router().renewParts()
    await router().parts()
    expect(partRequests.map(([, embedded]) => embedded)).toEqual([true, false, false])
    expect(requests.size).toBe(0)
  })

  it('partes montadas para outro login (trocado em outra aba): pede de novo uma vez, e não entra em laço', async () => {
    partsFor = 'ana' // o HTML saiu para a Ana; neste navegador não há mais ninguém
    const first = await router().parts()
    expect(first.login).toBe('ana')
    await flush()
    expect(router().view()).toBe(1)
    partsFor = ''
    expect((await router().parts()).login).toBe('')
    await flush()
    expect(partRequests.map(([, embedded]) => embedded)).toEqual([true, false])

    // O servidor insiste em outro login: uma tentativa, e para.
    partsFor = 'bia'
    router().renewParts()
    await router().parts()
    await flush()
    await router().parts()
    await flush()
    await router().parts()
    await flush()
    expect(partRequests).toHaveLength(4)
  })

  it('parte que o servidor não mandou: busca a página de novo uma vez, e não entra em laço', async () => {
    navigate('/loja')
    await reply('/loja.rsc')
    router().missingPart()
    expect(requests.get('/loja.rsc')).toBeDefined()
    await reply('/loja.rsc', page('loja nova'))
    expect(screen).toBe('loja nova')
    requests.clear()
    router().missingPart()
    expect(requests.size).toBe(0)

    // Outra página: vale tentar de novo.
    navigate('/outra')
    await reply('/outra.rsc')
    requests.clear()
    router().missingPart()
    expect(requests.get('/outra.rsc')).toBeDefined()
  })
})

describe('Server Actions', () => {
  /** Chama uma ação e devolve como respondê-la. */
  function call() {
    let settle!: { answer: (reply: ActionReply) => void; fail: (error: Error) => void }
    const sent = vi.fn(
      (_url: string, _signal: AbortSignal) =>
        new Promise<ActionReply>((answer, fail) => {
          settle = { answer, fail }
        }),
    )
    const result = window.__rscRouter!.act(sent)
    result.catch(() => {})
    return {
      result,
      sent,
      answer: async (reply: ActionReply) => {
        settle.answer(reply)
        await flush()
      },
      fail: async () => {
        settle.fail(new Error('rede'))
        await flush()
      },
    }
  }
  const updated = (name: string, value?: unknown): ActionReply => ({
    payload: { root: name },
    ...(value === undefined ? {} : { value: Promise.resolve(value) }),
  })

  it('mostra a página que veio com o resultado, sem outra busca nem histórico', async () => {
    const { length } = window.history
    const action = call()
    await flush()
    expect(action.sent.mock.calls[0]?.[0]).toBe('/inicio.rsc')
    await action.answer(updated('depois', 42))
    expect(await action.result).toEqual({ value: 42 })
    expect([screen, here(), requests.size, window.history.length]).toEqual(['depois', '/inicio', 0, length])
  })

  it('uma de cada vez, na ordem; a que falha não trava as outras', async () => {
    const [a, b, c] = [call(), call(), call()]
    await flush()
    expect(b.sent).not.toHaveBeenCalled()
    await a.answer(updated('a'))
    await b.fail()
    await expect(b.result).rejects.toThrow('rede')
    await c.answer(updated('c'))
    expect(screen).toBe('c')
  })

  it('navegação feita durante a ação vence, e é refeita quando a ação termina', async () => {
    const action = call()
    await flush()
    navigate('/outra')
    await reply('/outra.rsc', page('outra velha'))
    expect(screen).toBe('outra velha')
    requests.clear()
    await action.answer(updated('página antiga'))
    expect(screen).toBe('outra velha')
    await reply('/outra.rsc', page('outra nova'))
    expect([screen, here()]).toEqual(['outra nova', '/outra'])
  })

  it('redirect de uma ação não tira o usuário da página para onde ele já foi', async () => {
    const action = call()
    await flush()
    navigate('/outra')
    await action.answer({ ...updated('destino'), location: '/destino' })
    await reply('/outra.rsc')
    expect([screen, here()]).toEqual(['/outra.rsc', '/outra'])
  })

  it('refresh() pedido antes não sobrescreve o resultado', async () => {
    refresh()
    const action = call()
    await flush()
    await action.answer(updated('depois'))
    await reply('/inicio.rsc', page('antes'))
    expect(screen).toBe('depois')
  })

  it('durante uma navegação, a ação já devolve a página de destino', async () => {
    navigate('/a')
    const action = call()
    await flush()
    expect(action.sent.mock.calls[0]?.[0]).toBe('/a.rsc')
    await action.answer(updated('a atualizada'))
    await reply('/a.rsc', page('a velha'))
    expect([screen, here()]).toEqual(['a atualizada', '/a'])
  })

  it('redirect() com a página de destino: entrada nova no histórico, sem outra ida', async () => {
    const { length } = window.history
    const action = call()
    await flush()
    await action.answer({ ...updated('destino'), location: '/destino?x=1' })
    expect(await action.result).toBeNull()
    expect([screen, here(), requests.size, window.history.length]).toEqual(['destino', '/destino?x=1', 0, length + 1])
  })

  it('redirect() para fora: carregamento normal', async () => {
    const action = call()
    await flush()
    await action.answer({ redirect: 'https://exemplo.com/x' })
    expect(browserLoad.assign).toHaveBeenCalledWith('https://exemplo.com/x')
  })

  it.each(['answer', 'fail'] as const)('descarta as páginas pré-carregadas (%s)', async (how) => {
    prefetch('/a')
    const action = call()
    await flush()
    await action[how](updated('depois'))
    navigate('/a')
    await flush()
    expect(requests.has('/a.rsc')).toBe(true)
  })

  describe('página de um build mais novo que o desta aba', () => {
    it('a ação devolveu algo: a tela fica, com o resultado, e a pessoa é avisada', async () => {
      const action = call()
      await flush()
      await action.answer({ ...updated('nova', { error: 'Entre na sua conta' }), outdated: true })
      expect(await action.result).toEqual({ value: { error: 'Entre na sua conta' } })
      expect([screen, onOutdated.mock.calls.length]).toEqual(['inicial', 1])
      expect(browserLoad.reload).not.toHaveBeenCalled()
    })

    it('sem nada para mostrar, ou com redirect(): abre a página por inteiro', async () => {
      const first = call()
      await flush()
      await first.answer({ ...updated('nova'), outdated: true })
      expect(browserLoad.reload).toHaveBeenCalledOnce()
      const second = call()
      await flush()
      await second.answer({ ...updated('destino'), location: '/destino', outdated: true })
      expect(browserLoad.assign).toHaveBeenCalledWith('http://localhost:3000/destino')
      expect(screen).toBe('inicial')
    })
  })

  it('avisa o envio quando a pessoa sai da página', async () => {
    const action = call()
    await flush()
    const signal = action.sent.mock.calls[0]?.[1]
    refresh()
    expect(signal?.aborted).toBe(false)
    navigate('/outra')
    expect(signal?.aborted).toBe(true)
  })
})

describe('página por pessoa', () => {
  const login = (mark: string) => {
    document.cookie = `fluxstack_login=${mark}; path=/${mark ? '' : '; max-age=0'}`
  }
  const answer = async (url: string, root: string, mark?: string) => {
    const request = requests.get(url)
    requests.delete(url)
    request?.answer({ payload: { root, ...(mark === undefined ? {} : { login: mark }) } })
    await flush()
  }
  afterEach(() => login(''))

  it('é buscada de novo quando alguém sai; a que é igual para todos, não', async () => {
    login('ana')
    navigate('/conta')
    await answer('/conta.rsc', 'conta da Ana', 'ana')
    login('')
    window.__rscRouter?.loginChanged()
    await answer('/conta.rsc', 'conta de ninguém', '')
    expect(screen).toBe('conta de ninguém')

    navigate('/blog')
    await answer('/blog.rsc', 'blog')
    login('bia')
    window.__rscRouter?.loginChanged()
    expect(requests.size).toBe(0)
  })

  it('a pessoa saiu enquanto a página vinha: ela não fica na tela', async () => {
    login('ana')
    navigate('/conta')
    login('')
    await answer('/conta.rsc', 'conta da Ana', 'ana')
    await answer('/conta.rsc', 'conta de ninguém', '')
    expect(screen).toBe('conta de ninguém')
  })

  it('sem acordo entre servidor e navegador, tenta uma vez e para', async () => {
    login('ana')
    navigate('/conta')
    await answer('/conta.rsc', 'velha', 'outra')
    await answer('/conta.rsc', 'velha', 'outra')
    expect(requests.size).toBe(0)
  })
})
