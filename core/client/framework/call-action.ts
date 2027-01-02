// Server Actions no navegador: o React chama `callAction` quando um client component
// (ou um <form action>) usa uma função 'use server'.
import { createFromFetch, createTemporaryReferenceSet, encodeReply } from '@vitejs/plugin-rsc/browser'
import { ACTION_HEADER, LOCATION_HEADER, REDIRECT_HEADER } from '../../utils/rsc-action'
import { browserLoad } from './navigation'
import type { ActionFailure, RscPayload } from './payload'
import { showNotice } from './notice'
import type { ActionReply } from './router'
import { pageTexts } from './texts'
import { isOutdated } from './version'

/** Respostas do proxy enquanto o servidor não atende. */
const UNAVAILABLE = new Set([502, 503, 504])

let changed = false

/** Uma ação, uma gravação pela API ou `refresh()`: os dados podem ter mudado. */
export const dataChanged = (): void => {
  changed = true
}

/**
 * Depois disso, o navegador confere com o servidor antes de reaproveitar uma página que
 * guardou: o `stale-while-revalidate` dela (que o Firefox segue) mostraria o dado de antes.
 */
export const pageCacheMode = (): RequestCache => (changed ? 'no-cache' : 'default')

export async function offerReload(message: string, signal?: AbortSignal): Promise<void> {
  if (await showNotice(message, pageTexts().reload, signal)) browserLoad.reload()
}

/**
 * Acima do limite do servidor (MAX_REQUEST_BODY_BYTES, 10 MB por padrão) ele corta a conexão no meio do envio, e o
 * navegador só diz que não houve resposta.
 */
const BIG_BYTES = 5_000_000

const filesIn = (value: unknown): number => {
  if (value instanceof Blob) return value.size
  return value instanceof FormData ? [...value.values()].reduce((sum, item) => sum + filesIn(item), 0) : 0
}

interface Call {
  id: string
  /** Leva arquivos que podem passar do limite do servidor. */
  isBig: boolean
  body: BodyInit
  temporaryReferences: unknown
  /** Veio de um formulário: enquanto a ação não termina, o React mantém o que foi digitado. */
  isForm: boolean
  /** O envio não teve resposta. Mostra o aviso e diz se é para mandar de novo. Fora da fila de ações. */
  ask?: (() => Promise<boolean>) | undefined
}

async function send(rscUrl: string, call: Call, signal: AbortSignal): Promise<ActionReply | null> {
  const { id, body, temporaryReferences, isForm } = call
  dataChanged()
  // O token CSRF é posto pelo `fetch` (core/client/csrf-fetch.ts).
  const response = await fetch(rscUrl, { method: 'POST', body, headers: { [ACTION_HEADER]: id } }).catch(() => null)
  if (!response || (isForm && UNAVAILABLE.has(response.status))) {
    const { noAnswer, noAnswerBig, sendAgain } = pageTexts()
    const text = call.isBig && !response ? noAnswerBig : noAnswer
    if (!isForm) throw new Error(text)
    // Pode ter chegado ao servidor: só a pessoa decide enviar de novo.
    call.ask = () => showNotice(text, sendAgain, signal)
    return null
  }
  const redirect = response.headers.get(REDIRECT_HEADER)
  if (redirect) return { redirect }

  const type = response.headers.get('content-type') ?? ''
  if (!type.startsWith('text/x-component')) {
    if (isForm && response.status === 413) {
      // Um erro trocaria o formulário pela tela de erro, com o que foi escrito nele. A pessoa só precisa de outro arquivo.
      const reason = type.startsWith('text/plain') ? await response.text() : pageTexts().actionFailed
      call.ask = async () => {
        await showNotice(reason, pageTexts().understood, signal)
        return false
      }
      return null
    }
    if (isForm && response.status === 404) {
      // A ação não existe neste build. Recarregar já apagaria o texto.
      call.ask = async () => {
        await offerReload(pageTexts().notSent, signal)
        return false
      }
      return null
    }
    // As recusas do servidor são texto simples, feito para ser mostrado.
    const reason = type.startsWith('text/plain') ? await response.text() : ''
    throw new Error(reason || `${pageTexts().actionFailed} (${response.status}).`)
  }
  const payload = await createFromFetch<RscPayload | ActionFailure>(Promise.resolve(response), { temporaryReferences })
  if ('error' in payload) {
    const { message, digest } = payload.error
    throw Object.assign(new Error(message), { digest })
  }
  return {
    payload,
    value: payload.action,
    location: response.headers.get(LOCATION_HEADER) ?? undefined,
    outdated: isOutdated(response),
  }
}

/**
 * Com redirect() ou notFound() a ação não devolve nada, mas o `useActionState` pode
 * continuar na tela (num layout): ele fica com o estado que já tinha. O React chama a
 * ação com (...fixos, estado, formulário).
 */
function previousState(args: unknown[]): unknown {
  return args.at(-1) instanceof FormData ? args.at(-2) : undefined
}

export async function callAction(id: string, args: unknown[]): Promise<unknown> {
  const temporaryReferences = createTemporaryReferenceSet()
  const body = await encodeReply(args, { temporaryReferences })
  const router = window.__rscRouter
  if (!router) return browserLoad.reload()
  const isBig = args.reduce((sum: number, arg) => sum + filesIn(arg), 0) > BIG_BYTES
  const call: Call = { id, body, temporaryReferences, isBig, isForm: args.at(-1) instanceof FormData }
  for (;;) {
    call.ask = undefined
    const result = await router.act((rscUrl, signal) => send(rscUrl, call, signal))
    if (result) return result.value
    // `send` pode ter mudado `ask`, o que o TypeScript não vê.
    const { ask } = call as Call
    if (!ask || !(await ask())) return previousState(args)
  }
}
