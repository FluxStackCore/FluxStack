// Server Actions no servidor: decodifica o envio, executa a função e responde com a
// página já atualizada, numa ida só. Origem, tipo e tamanho do corpo já foram conferidos
// (core/plugins/built-in/rsc/action-gate.ts).
import {
  createTemporaryReferenceSet,
  decodeAction,
  decodeFormState,
  decodeReply,
  loadServerAction,
  renderToReadableStream,
} from '@vitejs/plugin-rsc/rsc'
import { openAction, requestRules } from '@core/plugins/built-in/rsc/action-context'
import { refuse } from '@core/plugins/built-in/rsc/action-gate'
import { onPage } from '@core/utils/page-language'
import { isPageRoute } from '@core/utils/page-route'
import { ACTION_HEADER, LOCATION_HEADER, REDIRECT_HEADER } from '@core/utils/rsc-action'
import { isControlFlow, parseRedirect } from './control-flow'
import { RSC_CONTENT_TYPE } from './navigation'
import type { ActionFailure } from './payload'
import { logError, publicError, renderRoute, resolveLocation, type RenderOptions } from './render-route'
import { addressOf, resolvePage, type ResolvedPage } from './routes'

export interface ActionCaller {
  ip: string
  pluginHooksHash?: string
}

type Action = (...args: unknown[]) => unknown

/** O envio decodificado, pronto para executar. */
interface Prepared {
  run: () => unknown
  form?: FormData
  temporaryReferences?: unknown
}

type Settled = { value: unknown } | { thrown: unknown }

const UNKNOWN_ACTION = 'Esta página está desatualizada. Recarregue e tente de novo.'
const INVALID_INPUT = 'Não foi possível ler os dados enviados.'
const GENERIC_ERROR = 'Não foi possível concluir a ação.'

/** A função, ou a recusa: 404 se ela não existe, 500 se o arquivo dela não carrega. */
async function findAction(id: string): Promise<Action | Response> {
  try {
    const action: unknown = await loadServerAction(id)
    return typeof action === 'function' ? (action as Action) : refuse(404, UNKNOWN_ACTION)
  } catch (error) {
    if (/server reference/.test(String(error))) return refuse(404, UNKNOWN_ACTION)
    logError(error, 'carregar uma ação', 'action')
    return refuse(500, GENERIC_ERROR)
  }
}

/** Chamada feita pelo JavaScript: id no header, argumentos no corpo. */
async function prepareCall(request: Request, id: string): Promise<Prepared | Response> {
  const action = await findAction(id)
  if (action instanceof Response) return action
  const temporaryReferences = createTemporaryReferenceSet()
  try {
    const multipart = request.headers.get('content-type')?.startsWith('multipart/')
    const args = await decodeReply(multipart ? await request.formData() : await request.text(), { temporaryReferences })
    if (Array.isArray(args)) return { run: () => action(...args), temporaryReferences }
  } catch {
    // argumentos que o React não reconhece
  }
  return refuse(400, INVALID_INPUT)
}

/** Formulário enviado sem JavaScript: o React pôs a ação em campos escondidos. */
async function prepareForm(request: Request): Promise<Prepared | Response> {
  let wanted: string | undefined
  try {
    const form = await request.formData()
    const run = (await decodeAction(form, {
      onServerReference: ({ id, name }) => {
        wanted ??= `${id}#${name}`
      },
    })) as (() => unknown) | null
    if (run) return { run, form }
  } catch {
    const found = wanted === undefined ? undefined : await findAction(wanted)
    if (found instanceof Response) return found
    return refuse(400, INVALID_INPUT)
  }
  return refuse(404, 'Não encontrado')
}

/** Página de destino do redirect(), se for uma daqui. */
function pageAt(location: string): ResolvedPage | null {
  if (!location.startsWith('/')) return null
  const { pathname } = new URL(location, 'http://localhost')
  const page = isPageRoute(pathname) ? resolvePage(pathname) : null
  return page?.route ? page : null
}

/** Resposta à chamada do JavaScript: o resultado e a página, no mesmo payload. */
async function answerCall(
  settled: Settled,
  page: ResolvedPage,
  base: string,
  options: RenderOptions,
): Promise<Response> {
  if ('thrown' in settled) {
    const target = parseRedirect(settled.thrown)
    if (target) {
      const location = resolveLocation(target.url, base)
      const next = requestRules.active ? null : pageAt(location)
      const result = next && (await renderRoute(next, { ...options, url: new URL(location, base) }))
      return result && 'body' in result
        ? new Response(result.body, {
            status: result.status,
            headers: { 'Content-Type': RSC_CONTENT_TYPE, [LOCATION_HEADER]: location },
          })
        : new Response(null, { status: 204, headers: { [REDIRECT_HEADER]: location } })
    }
    if (!isControlFlow(settled.thrown)) {
      const { message } = publicError(settled.thrown, GENERIC_ERROR)
      const failure: ActionFailure = {
        error: { message, digest: logError(settled.thrown, page.route?.path ?? page.pathname, 'action') },
      }
      return new Response(renderToReadableStream(failure), {
        status: 500,
        headers: { 'Content-Type': RSC_CONTENT_TYPE },
      })
    }
  }
  const result = await renderRoute(page, {
    ...options,
    // Numa promise: um valor que não serializa falha sozinho, sem derrubar a página.
    ...('value' in settled ? { extra: { action: Promise.resolve(settled.value) } } : { failure: settled.thrown }),
  })
  return 'redirect' in result
    ? new Response(null, { status: 204, headers: { [REDIRECT_HEADER]: resolveLocation(result.redirect, base) } })
    : new Response(result.body, { status: result.status, headers: { 'Content-Type': RSC_CONTENT_TYPE } })
}

/** Resposta ao formulário sem JavaScript: a página inteira, com o estado do `useActionState`. */
async function answerForm(
  settled: Settled,
  form: FormData,
  page: ResolvedPage,
  base: string,
  options: RenderOptions,
): Promise<Response> {
  // Sempre 303: um 307 faria o navegador repetir o POST no destino.
  const seeOther = (url: string) =>
    new Response(null, { status: 303, headers: { Location: resolveLocation(url, base) } })

  const state: Pick<RenderOptions, 'extra' | 'failure'> = {}
  if ('value' in settled) {
    state.extra = { formState: (await decodeFormState(settled.value, form)) ?? null }
  } else {
    const target = parseRedirect(settled.thrown)
    if (target) return seeOther(target.url)
    state.failure = isControlFlow(settled.thrown)
      ? settled.thrown
      : Object.assign(new Error(publicError(settled.thrown, GENERIC_ERROR).message), {
          digest: logError(settled.thrown, page.route?.path ?? page.pathname, 'action'),
        })
  }
  const result = await renderRoute(page, { ...options, ...state })
  return 'redirect' in result
    ? seeOther(result.redirect)
    : new Response(result.body, { status: result.status, headers: { 'Content-Type': 'text/html; charset=utf-8' } })
}

export async function handleAction(request: Request, { ip, pluginHooksHash }: ActionCaller): Promise<Response> {
  const url = new URL(request.url)
  const id = request.headers.get(ACTION_HEADER)
  const prepared = id === null ? await prepareForm(request) : await prepareCall(request, id)
  if (prepared instanceof Response) return prepared

  // O render abaixo já é o mesmo para todos, menos o de página com `cache = false`.
  const action = openAction(request, ip)
  const page = resolvePage(url.pathname.replace(/\.rsc$/, '') || '/')
  const settled = await action.run(async (): Promise<Settled> => {
    try {
      return { value: await onPage(page, () => prepared.run()) }
    } catch (thrown) {
      return { thrown }
    }
  })

  const base = new URL(addressOf(page), url).href
  const { form, temporaryReferences } = prepared
  const { visitor } = action
  const response = form
    ? await answerForm(settled, form, page, base, { variant: 'html', pluginHooksHash, visitor })
    : await answerCall(settled, page, base, { variant: 'rsc', pluginHooksHash, visitor, temporaryReferences })

  for (const cookie of action.setCookies()) response.headers.append('Set-Cookie', cookie)
  return response
}
