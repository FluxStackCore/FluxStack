import type { LiveRefusal } from '@fluxstack/live'
import type { ViteDevServer, Logger as ViteLogger } from 'vite'
import type { ErrorInfo } from '@core/server/monitoring/errors'
import { processSingleton } from './process-singleton'

export interface ReadyInfo {
  port: number
  host: string
  swagger: boolean
}

/** O que o `bun run dev` acrescenta ao servidor: tela de erro e terminal. Quem implementa é core/dev/tools.ts. */
export interface DevTools {
  /** O terminal é dele; false quando o log vai para arquivo ou sai em JSON. */
  terminal: boolean
  report(error: unknown, info: ErrorInfo): void
  /** O que o React estava desenhando quando o erro aconteceu. */
  drawing(error: unknown, componentStack: string | null | undefined): void
  /** O servidor recusou um pedido de um Live Component. */
  refused(refusal: LiveRefusal): void
  log(level: 'debug' | 'info' | 'warn' | 'error', message: unknown, args: unknown[], file: string): void
  request(method: string, path: string, status: number, ms: number): void
  /** Chegou um pedido. `local`: veio desta máquina, a única que recebe código e mensagens de erro. */
  began(request: Request, local: boolean): void
  /** Por que o pedido em andamento foi recusado: vai no fim da linha dele no terminal. */
  note(reason: string): void
  /** A página acabou de ser montada: os erros da vez anterior somem da tela. */
  pageDone(): void
  errorPage(error: unknown): Response
  ready(info: ReadyInfo): void
  connect(server: ViteDevServer): void
  viteLogger: ViteLogger
}

/** Vazio em produção, nos testes e em `bun app/server/index.ts`. */
export const devTools = processSingleton('dev-tools', (): { current?: DevTools } => ({}))
