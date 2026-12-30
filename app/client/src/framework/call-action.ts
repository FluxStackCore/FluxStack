// Server Actions no navegador: o React chama `callAction` quando um client component
// (ou um <form action>) usa uma função 'use server'.
import { createFromFetch, createTemporaryReferenceSet, encodeReply } from '@vitejs/plugin-rsc/browser'
import { CSRF_COOKIE } from '@core/utils/csrf'
import { ACTION_HEADER, LOCATION_HEADER } from '@core/utils/rsc-action'
import { browserLoad, REDIRECT_HEADER } from './navigation'
import type { ActionFailure, RscPayload } from './payload'
import type { ActionReply } from './router'

let acted = false

/**
 * Depois de uma ação, o navegador confere com o servidor antes de reaproveitar uma página
 * que guardou: o `stale-while-revalidate` dela mostraria o dado de antes.
 */
export const pageCacheMode = (): RequestCache => (acted ? 'no-cache' : 'default')

const readCsrfToken = () =>
  document.cookie
    .split('; ')
    .find((cookie) => cookie.startsWith(`${CSRF_COOKIE}=`))
    ?.slice(CSRF_COOKIE.length + 1)

/** O token vem num cookie junto com o HTML; se ele não estiver lá, pede um. */
async function csrfToken(): Promise<string> {
  const saved = readCsrfToken()
  if (saved) return saved
  const { token = '' }: { token?: string } = await fetch('/api/__csrf').then(
    (response) => response.json(),
    () => ({}),
  )
  return token
}

async function send(rscUrl: string, id: string, body: BodyInit, temporaryReferences: unknown): Promise<ActionReply> {
  acted = true
  const response = await fetch(rscUrl, {
    method: 'POST',
    body,
    headers: { [ACTION_HEADER]: id, 'X-CSRF-Token': await csrfToken() },
  })
  const redirect = response.headers.get(REDIRECT_HEADER)
  if (redirect) return { redirect }

  const type = response.headers.get('content-type') ?? ''
  if (!type.startsWith('text/x-component')) {
    // As recusas do servidor são texto simples, feito para ser mostrado.
    const reason = type.startsWith('text/plain') ? await response.text() : ''
    throw new Error(reason || `Não foi possível concluir a ação (${response.status}).`)
  }
  const payload = await createFromFetch<RscPayload | ActionFailure>(Promise.resolve(response), { temporaryReferences })
  if ('error' in payload) {
    const { message, digest } = payload.error
    throw Object.assign(new Error(message), { digest })
  }
  return { payload, value: payload.action, location: response.headers.get(LOCATION_HEADER) ?? undefined }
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
  const result = await router.act((rscUrl) => send(rscUrl, id, body, temporaryReferences))
  return result ? result.value : previousState(args)
}
