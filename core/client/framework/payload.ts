// O payload RSC viaja DENTRO do HTML: o navegador hidrata com exatamente o que
// foi renderizado, sem pedir a página de novo ao servidor.
import type { ReactNode } from 'react'
import type { ReactFormState } from 'react-dom/client'
import type {} from './vite-rsc' // import.meta.viteRsc, também para o projeto que põe o próprio entry.ssr

/** Raiz do que o servidor manda ao navegador (HTML inicial e navegações `.rsc`). */
export interface RscPayload {
  root: ReactNode
  /** Resposta de uma Server Action chamada pelo JavaScript: o que ela devolveu. */
  action?: Promise<unknown>
  /** Resposta de um formulário enviado sem JavaScript: o estado do `useActionState`. */
  formState?: ReactFormState | null
  /** Só na página montada para quem pediu (`cache = false`): a marca do login dela (core/utils/login-cookie.ts). */
  login?: string
}

/** O que o servidor monta para quem pediu, dentro de uma página igual para todos (./personal.tsx). */
export interface PageParts {
  /** A marca do login de quem pediu (core/utils/login-cookie.ts); vazia se ninguém entrou. */
  login: string
  /** Pelo id que o lugar de cada parte leva. */
  parts: Record<string, ReactNode>
}

/** Uma Server Action que falhou: não traz página. */
export interface ActionFailure {
  error: { message: string; digest: string }
}

type Row = string | { b64: string }

declare global {
  interface Window {
    __rscRows?: { push(row: Row): unknown }
    /** As partes pessoais (./personal.tsx), que chegam do mesmo jeito, depois da página. */
    __rscParts?: { push(row: Row): unknown }
  }
}

const TRAILER = '</body></html>'

type RowList = '__rscRows' | '__rscParts'

export function rowScript(chunk: Uint8Array, list: RowList = '__rscRows'): string {
  let row: Row
  try {
    row = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(chunk)
  } catch {
    row = { b64: btoa(Array.from(chunk, (byte) => String.fromCharCode(byte)).join('')) }
  }
  // `<` escapado: o conteúdo da página não consegue fechar a tag <script>.
  return `<script>(self.${list}||=[]).push(${JSON.stringify(row).replace(/</g, '\\u003c')})</script>`
}

/** Servidor: junta o HTML e o payload num só envio, cada pedaço assim que fica pronto. */
export function embedPayload(
  html: ReadableStream<Uint8Array>,
  flight: ReadableStream<Uint8Array>,
  onCancel?: () => void,
): ReadableStream<Uint8Array> {
  const htmlReader = html.getReader()
  const flightReader = flight.getReader()
  const encoder = new TextEncoder()
  const decoder = new TextDecoder()
  let markup = ''
  let scripts = ''
  let started = false
  let timer: ReturnType<typeof setTimeout> | undefined

  return new ReadableStream<Uint8Array>({
    async start(controller) {
      const flush = () => {
        timer = undefined
        if (!started && !markup) return // o payload nunca sai antes do <html>
        started = true
        // O React fecha o documento no fim; os scripts precisam vir antes disso.
        const closing = markup.endsWith(TRAILER)
        const body = (closing ? markup.slice(0, -TRAILER.length) : markup) + scripts
        markup = closing ? TRAILER : ''
        scripts = ''
        if (body) controller.enqueue(encoder.encode(body))
      }
      // O React entrega cada etapa em vários pedaços seguidos, cortados no meio de
      // tags. Esperar um ciclo garante que os scripts só entrem entre etapas.
      const schedule = () => {
        timer ??= setTimeout(flush, 0)
      }
      const pump = async (reader: ReadableStreamDefaultReader<Uint8Array>, add: (chunk: Uint8Array) => void) => {
        for (let next = await reader.read(); !next.done; next = await reader.read()) {
          add(next.value)
          schedule()
        }
      }
      try {
        await Promise.all([
          pump(htmlReader, (chunk) => {
            markup += decoder.decode(chunk, { stream: true })
          }),
          pump(flightReader, (chunk) => {
            scripts += rowScript(chunk)
          }),
        ])
        clearTimeout(timer)
        flush()
        if (markup) controller.enqueue(encoder.encode(markup))
        controller.close()
      } catch (error) {
        clearTimeout(timer)
        controller.error(error)
      }
    },
    async cancel(reason) {
      onCancel?.()
      clearTimeout(timer)
      await Promise.all([htmlReader.cancel(reason), flightReader.cancel(reason)])
    },
  })
}

/** Navegador: o payload embutido no HTML, que continua chegando enquanto a página carrega. */
export function readEmbeddedPayload(list: RowList = '__rscRows'): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder()
  return new ReadableStream<Uint8Array>({
    start(controller) {
      const push = (row: Row) =>
        controller.enqueue(
          typeof row === 'string' ? encoder.encode(row) : Uint8Array.from(atob(row.b64), (char) => char.charCodeAt(0)),
        )
      const early = window[list]
      if (Array.isArray(early)) early.forEach(push)
      window[list] = { push }
      if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', () => controller.close(), { once: true })
      } else {
        controller.close()
      }
    },
  })
}

/** Navegador: as partes pessoais que vieram no HTML; null se ele terminou sem nenhuma (o servidor não as montou). */
export async function readEmbeddedParts(): Promise<ReadableStream<Uint8Array> | null> {
  const reader = readEmbeddedPayload('__rscParts').getReader()
  const first = await reader.read()
  if (first.done) return null
  return new ReadableStream<Uint8Array>({
    start: (controller) => controller.enqueue(first.value),
    async pull(controller) {
      const next = await reader.read()
      if (next.done) controller.close()
      else controller.enqueue(next.value)
    },
    cancel: (reason) => reader.cancel(reason),
  })
}
