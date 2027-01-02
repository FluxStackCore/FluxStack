// Página igual para todos com uma parte de cada pessoa (framework/personal.tsx): a cópia guardada serve a todos,
// e o que é montado para uma pessoa só vai na resposta dela, que nenhum cache pode guardar.
import { describe, expect, it, vi } from 'vitest'
import { MemoryPageStore, PAGE_CACHE_PREFIX, type CachedPage } from '@core/plugins/built-in/rsc/cache'
import { PageCacheRegistry } from '@core/plugins/built-in/rsc/revalidate'
import { currentScope, type PagePart } from '@core/plugins/built-in/rsc/scope'
import { servePage, type ServePageOptions } from '@core/plugins/built-in/rsc/serve'
import { onError } from '@core/server/monitoring/errors'

const NO_STORE = 'private, no-store'
const CART: PagePart = { id: 'cart:1', name: 'cart', props: '{}' }

interface Setup {
  shared?: boolean
  personal?: boolean
  /** O render da página: demora, status e se usa a parte. */
  page?: { wait?: number; status?: number; parts?: PagePart[] }
  renderParts?: ServePageOptions['renderParts'] | null
}

function setup({ shared = true, personal = false, page = {}, renderParts }: Setup = {}) {
  let renders = 0
  const seen: string[] = []
  const store = new MemoryPageStore()
  const options: ServePageOptions = {
    store,
    registry: new PageCacheRegistry(),
    cacheEnabled: true,
    ttl: 60,
    swr: 60,
    browserMaxAge: 0,
    maxEntryBytes: 1e6,
    sessionCookie: 'fluxstack_session',
    shared,
    personal,
    ...(renderParts === null
      ? {}
      : {
          renderParts:
            renderParts ??
            ((request, parts, embed) => {
              const who = request.headers.get('cookie') ?? request.headers.get('authorization') ?? 'ninguém'
              const text = `${parts.map(({ id }) => id).join()} de ${who} em ${new URL(request.url).search}`
              return new Blob([embed ? `<script>${text}</script>` : text]).stream()
            }),
        }),
  }
  const handler = async (request: Request) => {
    renders++
    seen.push(`${request.headers.get('cookie')}|${request.headers.get('authorization')}|${new URL(request.url).search}`)
    for (const part of page.parts ?? [CART]) currentScope()?.parts.set(part.id, part)
    const rsc = new URL(request.url).pathname.endsWith('.rsc')
    const body = rsc ? 'payload' : '<html><body>produto</body></html>'
    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        if (page.wait) await new Promise((resolve) => setTimeout(resolve, page.wait))
        controller.enqueue(new TextEncoder().encode(body))
        controller.close()
      },
    })
    return new Response(stream, {
      status: page.status ?? 200,
      headers: { 'content-type': rsc ? 'text/x-component' : 'text/html' },
    })
  }
  const visit = async (headers: Record<string, string> = {}, address = '/p', extra: Partial<ServePageOptions> = {}) => {
    const response = await servePage(new Request(`http://x${address}`, { headers }), handler, { ...options, ...extra })
    return {
      text: await response.text(),
      status: response.status,
      cache: response.headers.get('cache-control'),
      etag: response.headers.get('etag'),
      type: response.headers.get('content-type'),
    }
  }
  const parts = (headers: Record<string, string> = {}, address = '/p.rsc') =>
    visit(headers, address, { onlyParts: true })
  const storedPage = (variant: 'html' | 'rsc' = 'html') => store.get<CachedPage>(`${PAGE_CACHE_PREFIX}${variant}:/p`)
  return { visit, parts, renders: () => renders, seen, options, storedPage }
}

const session = (name: string) => ({ cookie: `XSRF-TOKEN=t; fluxstack_session=${name}` })

describe('no HTML', () => {
  it('monta a página uma vez e a parte para cada pessoa, antes de o HTML fechar', async () => {
    const { visit, renders, seen } = setup()
    const ana = await visit(session('ana'))
    const bia = await visit(session('bia'), '/p?utm_source=x')
    const anon = await visit({ cookie: 'XSRF-TOKEN=t' })
    expect(ana.text).toBe(
      '<html><body>produto<script>cart:1 de XSRF-TOKEN=t; fluxstack_session=ana em </script></body></html>',
    )
    expect(bia.text).toContain('cart:1 de XSRF-TOKEN=t; fluxstack_session=bia em ?utm_source=x')
    expect(anon.text).toContain('cart:1 de XSRF-TOKEN=t em ')
    expect(renders()).toBe(1)
    // O render que vai para o cache não viu ninguém.
    expect(seen).toEqual(['null|null|'])
  })

  it('a resposta com parte pessoal nunca pode ser guardada por um CDN nem pelo navegador, nem vira 304', async () => {
    const { visit } = setup()
    const people: Record<string, string>[] = [
      session('ana'),
      { cookie: 'XSRF-TOKEN=t' },
      { authorization: 'Bearer x' },
      {},
    ]
    for (const headers of people) {
      for (let i = 0; i < 2; i++) {
        const response = await visit({ ...headers, 'if-none-match': '*' })
        expect(response.cache).toBe(NO_STORE)
        expect(response.etag).toBeNull()
        expect(response.status).toBe(200)
      }
    }
  })

  it('o que fica guardado é só a página, com a lista do que falta; a parte de ninguém entra', async () => {
    const { visit, storedPage } = setup()
    await visit(session('ana'))
    const stored = await storedPage()
    expect(stored?.html).toBe('<html><body>produto</body></html>')
    expect(stored?.parts).toEqual([CART])
  })

  it('vale para a página ainda em envio, e quem chega junto recebe a própria parte', async () => {
    const { visit, renders } = setup({ page: { wait: 60 } })
    const [ana, bia] = await Promise.all([visit(session('ana')), visit(session('bia'))])
    expect(ana.text).toContain('fluxstack_session=ana')
    expect(ana.text).not.toContain('bia')
    expect(bia.text).toContain('fluxstack_session=bia')
    expect(bia.text).not.toContain('ana')
    expect(ana.text.endsWith('</script></body></html>')).toBe(true)
    expect(renders()).toBe(1)
  })

  it('página sem `cache` declarado: quem entrou recebe um render próprio, com a parte', async () => {
    const { visit, renders } = setup({ shared: false })
    const ana = await visit(session('ana'))
    await visit(session('ana'))
    expect(ana.text).toContain('cart:1 de XSRF-TOKEN=t; fluxstack_session=ana')
    expect(ana.cache).toBe(NO_STORE)
    expect(renders()).toBe(2)
  })

  it('página que não é 200 (tela de não encontrado com a moldura) também recebe a parte', async () => {
    const { visit } = setup({ page: { status: 404 } })
    const response = await visit(session('ana'))
    expect(response.status).toBe(404)
    expect(response.text).toContain('cart:1 de XSRF-TOKEN=t; fluxstack_session=ana')
    expect(response.cache).toBe(NO_STORE)
  })

  it('a parte que não consegue ser montada não derruba a página', async () => {
    const { visit } = setup({
      renderParts: () => {
        throw new Error('quebrou')
      },
    })
    const response = await visit(session('ana'))
    expect(response.status).toBe(200)
    expect(response.text).toBe('<html><body>produto</body></html>')
    expect(response.cache).toBe(NO_STORE)
  })

  it('quem foi embora antes da parte não é um erro do servidor, e a parte para de ser montada', async () => {
    const seen = vi.fn()
    const off = onError(seen)
    let stopped = false
    const { visit, options } = setup()
    await visit(session('ana'))
    const slow = () =>
      new ReadableStream<Uint8Array>({
        async pull(controller) {
          await new Promise((resolve) => setTimeout(resolve, 20))
          controller.enqueue(new TextEncoder().encode('<script>parte</script>'))
        },
        cancel: () => void (stopped = true),
      })
    const response = await servePage(
      new Request('http://x/p', { headers: session('bia') }),
      async () => new Response(null, { status: 500 }),
      { ...options, renderParts: slow },
    )
    const reader = response.body!.getReader()
    await reader.read()
    await reader.cancel()
    await new Promise((resolve) => setTimeout(resolve, 60))
    off()
    expect(seen).not.toHaveBeenCalled()
    expect(stopped).toBe(true)
  })

  it('página sem parte continua saindo `public`, com ETag', async () => {
    const { visit } = setup({ page: { parts: [] } })
    await visit(session('ana'))
    const again = await visit(session('ana'))
    expect(again.cache).toMatch(/^public/)
    expect(again.etag).not.toBeNull()
  })

  it('página de quem entrou, pronta e sem parte: sai inteira, sem passar pelo stream que junta as partes (#175)', async () => {
    const { options, visit } = setup({ shared: false, page: { parts: [] } })
    const renderParts = vi.spyOn(options, 'renderParts')
    const streams = vi.spyOn(Blob.prototype, 'stream')
    try {
      const ana = await visit(session('ana'))
      expect(ana).toMatchObject({ text: '<html><body>produto</body></html>', cache: NO_STORE, etag: null })
      expect(streams).not.toHaveBeenCalled()
      expect(renderParts).not.toHaveBeenCalled()
      // Controle: com a parte, a página pronta volta a ser um stream, para ela entrar no fim.
      const withPart = await setup({ shared: false }).visit(session('ana'))
      expect(withPart.text).toContain('cart:1 de ')
      expect(streams).toHaveBeenCalled()
    } finally {
      streams.mockRestore()
    }
  })

  it.each([{ shared: false }, { shared: true }])(
    'a página pronta sai sem esperar a parte que demora: %o',
    async (kind) => {
      const { promise, resolve: partReady } = Promise.withResolvers<void>()
      const { options, visit } = setup({
        ...kind,
        renderParts: async () => {
          await promise
          return new Blob(['<script>parte</script>']).stream()
        },
      })
      if (kind.shared) void visit(session('bia')) // a de Ana sai da cópia guardada
      await new Promise((resolve) => setTimeout(resolve, 20))
      const request = new Request('http://x/p', { headers: session('ana') })
      const handler = async () => {
        currentScope()?.parts.set(CART.id, CART)
        return new Response('<html><body>produto</body></html>', { headers: { 'content-type': 'text/html' } })
      }
      const reader = (await servePage(request, handler, options)).body!.getReader()
      const decoder = new TextDecoder()
      expect(decoder.decode((await reader.read()).value)).toBe('<html><body>produto')
      partReady()
      let rest = ''
      for (let step = await reader.read(); !step.done; step = await reader.read()) rest += decoder.decode(step.value)
      expect(rest).toBe('<script>parte</script></body></html>')
    },
  )

  it('página de quem entrou ainda em montagem, sem parte: chega inteira', async () => {
    const { visit } = setup({ shared: false, page: { wait: 30, parts: [] } })
    expect(await visit(session('ana'))).toMatchObject({ text: '<html><body>produto</body></html>', cache: NO_STORE })
  })

  it('projeto sem `renderParts` (entry antigo): a página sai, sem parte e sem ir para um CDN', async () => {
    const { visit } = setup({ renderParts: null })
    await visit(session('ana'))
    const again = await visit(session('ana'))
    expect(again.text).toBe('<html><body>produto</body></html>')
    expect(again.cache).toBe(NO_STORE)
  })
})

describe('na navegação', () => {
  it('a página (.rsc) continua igual para todos e `public`; as partes vêm em outro pedido, só de quem pediu', async () => {
    const { visit, parts, renders, seen } = setup()
    await visit(session('ana'), '/p.rsc')
    const page = await visit(session('bia'), '/p.rsc?q=1')
    expect(page.text).toBe('payload')
    expect(page.cache).toMatch(/^public/)

    const ana = await parts(session('ana'), '/p.rsc?q=azul')
    const bia = await parts(session('bia'))
    expect(ana.text).toBe('cart:1 de XSRF-TOKEN=t; fluxstack_session=ana em ?q=azul')
    expect(bia.text).toBe('cart:1 de XSRF-TOKEN=t; fluxstack_session=bia em ')
    for (const response of [ana, bia]) {
      expect(response.cache).toBe(NO_STORE)
      expect(response.etag).toBeNull()
      expect(response.type).toContain('text/x-component')
    }
    expect(renders()).toBe(1)
    expect(seen).toEqual(['null|null|'])
  })

  it('sem cópia guardada, monta a página (sem ninguém) para saber as partes', async () => {
    const { parts, renders, seen, storedPage } = setup()
    const ana = await parts(session('ana'))
    expect(ana.text).toContain('fluxstack_session=ana')
    expect(renders()).toBe(1)
    expect(seen).toEqual(['null|null|'])
    expect((await storedPage('rsc'))?.html).toBe('payload')
  })

  it('o navegador não escolhe as partes nem as props: vêm da cópia do servidor', async () => {
    const { parts } = setup()
    const response = await parts({ ...session('ana'), 'x-rsc-parts': 'admin:1' }, '/p.rsc?parts=admin:1&props={"id":2}')
    expect(response.text.split(' de ')[0]).toBe('cart:1')
  })

  it('página com `cache = false` já traz as partes: o pedido delas vem vazio, sem montar nada', async () => {
    const { parts, renders } = setup({ personal: true })
    const response = await parts(session('ana'))
    expect(response.text).toBe(' de XSRF-TOKEN=t; fluxstack_session=ana em ')
    expect(response.cache).toBe(NO_STORE)
    expect(renders()).toBe(0)
  })

  it('página sem `cache` declarado, de quem entrou: monta e responde só com as partes', async () => {
    const { parts } = setup({ shared: false })
    const response = await parts(session('ana'))
    expect(response.text).toBe('cart:1 de XSRF-TOKEN=t; fluxstack_session=ana em ')
    expect(response.cache).toBe(NO_STORE)
  })

  it('um link que só apareceu na tela não monta parte nenhuma', async () => {
    const { visit, renders } = setup()
    const response = await visit({ ...session('ana'), 'x-rsc-nearby': '1' }, '/p.rsc')
    expect(response.status).toBe(204)
    expect(renders()).toBe(0)
  })
})
