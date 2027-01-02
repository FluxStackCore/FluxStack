// @vitest-environment jsdom
// Envio de um formulário quando o servidor não responde ou já é de outro build.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { callAction, dataChanged, pageCacheMode } from '@core/client/framework/call-action'
import { browserLoad } from '@core/client/framework/navigation'
import type { SendAction } from '@core/client/framework/router'

vi.mock('@vitejs/plugin-rsc/browser', () => ({
  createTemporaryReferenceSet: () => new Map(),
  encodeReply: async () => 'corpo',
  createFromFetch: async () => ({ root: null, action: Promise.resolve('gravado') }),
}))

const request = vi.fn<typeof fetch>()
const flush = () => new Promise((resolve) => setTimeout(resolve, 5))
const notice = () => document.querySelector('[role=alert]')
const accept = () => notice()!.querySelector('button')!.click()
const ok = () => new Response('', { headers: { 'content-type': 'text/x-component' } })
let leave: AbortController

beforeEach(() => {
  leave = new AbortController()
  vi.spyOn(document, 'cookie', 'get').mockReturnValue('XSRF-TOKEN=t')
  request.mockReset()
  vi.stubGlobal('fetch', request)
  vi.spyOn(browserLoad, 'reload').mockImplementation(() => {})
  const act = async (send: SendAction) => {
    const reply = await send('/blog.rsc', leave.signal)
    return reply && 'value' in reply ? { value: await reply.value } : null
  }
  window.__rscRouter = {
    act,
    navigate() {},
    refresh() {},
    prefetch() {},
    nearby() {},
    forget() {},
    loginChanged() {},
    subscribe: () => () => {},
    opening: () => null,
    view: () => 0,
    parts: async () => ({ login: '', parts: {} }),
    missingPart() {},
    renewParts() {},
  }
})
afterEach(() => {
  leave.abort()
  document.documentElement.lang = ''
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

it('depois de uma gravação, as páginas são conferidas com o servidor', () => {
  expect(pageCacheMode()).toBe('default')
  dataChanged()
  expect(pageCacheMode()).toBe('no-cache')
})

describe('formulário', () => {
  it('sem resposta: espera a pessoa mandar de novo, e só então repete', async () => {
    request.mockRejectedValueOnce(new TypeError('Failed to fetch')).mockResolvedValueOnce(ok())
    const result = callAction('id', ['antes', new FormData()])
    await flush()
    expect(notice()?.textContent).toContain('o servidor não respondeu')
    expect(request).toHaveBeenCalledOnce()
    accept()
    expect(await result).toBe('gravado')
    expect(request).toHaveBeenCalledTimes(2)
    expect(notice()).toBeNull()
  })

  // O servidor corta a conexão de um envio acima do limite, e o aviso mandava conferir a internet.
  it('sem resposta e com um arquivo grande: o aviso fala do tamanho', async () => {
    request.mockRejectedValue(new TypeError('Failed to fetch'))
    const form = new FormData()
    form.append('foto', new File([new Uint8Array(6_000_000)], 'foto.jpg'))
    void callAction('id', ['antes', form])
    await flush()
    expect(notice()?.textContent).toContain('o arquivo pode ser grande demais')
    await expect(callAction('id', [form.get('foto')])).rejects.toThrow('o arquivo pode ser grande demais')
  })

  it('enquanto o aviso espera, as outras ações da tela continuam saindo', async () => {
    let queue: Promise<unknown> = Promise.resolve()
    const direct = window.__rscRouter!.act
    window.__rscRouter!.act = (send) => {
      const result = queue.then(() => direct(send))
      queue = result.catch(() => {})
      return result
    }
    request.mockRejectedValueOnce(new TypeError('Failed to fetch')).mockImplementation(async () => ok())
    const form = callAction('id', ['antes', new FormData()])
    await flush()
    expect(await callAction('outra', [1])).toBe('gravado')
    expect(notice()).not.toBeNull()
    accept()
    expect(await form).toBe('gravado')
  })

  it('proxy com o servidor fora do ar (502) também não perde o formulário', async () => {
    request.mockResolvedValueOnce(new Response('Bad Gateway', { status: 502 }))
    void callAction('id', [new FormData()])
    await flush()
    expect(notice()).not.toBeNull()
  })

  it('sair da página desiste do envio e tira o aviso', async () => {
    request.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    const result = callAction('id', ['antes', new FormData()])
    await flush()
    leave.abort()
    expect(await result).toBe('antes')
    expect([notice(), request.mock.calls.length]).toEqual([null, 1])
  })

  it('arquivo acima do limite: avisa, e o formulário continua na tela com o que foi escrito', async () => {
    request.mockResolvedValueOnce(
      new Response('Escolha um arquivo menor.', { status: 413, headers: { 'content-type': 'text/plain' } }),
    )
    const result = callAction('id', ['antes', new FormData()])
    await flush()
    expect(notice()?.textContent).toContain('Escolha um arquivo menor.')
    accept()
    expect(await result).toBe('antes')
    expect(request).toHaveBeenCalledOnce()
  })

  it('ação que não existe mais no servidor: avisa e só recarrega se a pessoa quiser', async () => {
    request.mockResolvedValueOnce(
      new Response('desatualizada', { status: 404, headers: { 'content-type': 'text/plain' } }),
    )
    void callAction('id', ['antes', new FormData()])
    await flush()
    expect(notice()?.textContent).toContain('o envio não foi feito')
    expect(browserLoad.reload).not.toHaveBeenCalled()
    accept()
    await flush()
    expect(browserLoad.reload).toHaveBeenCalledOnce()
  })
})

it('os avisos saem no idioma da página, e em inglês nos que o framework não fala', async () => {
  for (const [lang, text, button] of [
    ['pt-BR', 'o servidor não respondeu', 'Enviar de novo'],
    ['en', 'the server did not answer', 'Send again'],
    ['es', 'the server did not answer', 'Send again'],
  ] as const) {
    document.documentElement.lang = lang
    request.mockRejectedValueOnce(new TypeError('Failed to fetch')).mockResolvedValueOnce(ok())
    const result = callAction('id', ['antes', new FormData()])
    await flush()
    expect(notice()?.textContent).toContain(text)
    expect(notice()?.querySelector('button')?.textContent).toBe(button)
    accept()
    await result
  }
})

it('chamada direta (sem formulário) rejeita, para quem chamou tratar', async () => {
  request.mockRejectedValueOnce(new TypeError('Failed to fetch'))
  await expect(callAction('id', [1])).rejects.toThrow('o servidor não respondeu')
  expect(notice()).toBeNull()
})
