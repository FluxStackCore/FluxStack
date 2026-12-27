'use client'
// Parte client do LivePage: Provider da conexão Live, params e o isolamento de
// um demo que quebra. Use <LivePage>, não este componente direto.
import { Suspense, type ComponentType, type ReactNode } from 'react'
import { LiveComponentsProvider } from '@/core/client'
import { LiveErrorBoundary } from '../components/LiveErrorBoundary'
import { LIVE_TRANSPORT } from './liveTransport'
import { ClientOnly } from './ClientOnly'
import { KeepTyped } from './KeepTyped'
import { ParamsProvider } from './params'
import type { RouteParams } from './routes'

function Loading() {
  return (
    <div className="flex w-full items-center justify-center rounded-lg border border-white/10 bg-white/[0.02] p-12 text-sm text-gray-500">
      <span className="mr-2 inline-block h-3 w-3 animate-pulse rounded-full bg-theme" />
      Conectando ao Live…
    </div>
  )
}

export interface LiveShellProps {
  params: RouteParams
  ssr: boolean
  /** Componentes client dos children. Não é lido: recebê-los faz o React esperar o código deles (ver LivePage). */
  preload: ComponentType[]
  children: ReactNode
}

export function LiveShell({ params, ssr, children }: LiveShellProps) {
  return (
    <ParamsProvider params={params}>
      <LiveComponentsProvider transport={LIVE_TRANSPORT} autoConnect reconnectInterval={1000} heartbeatInterval={30000}>
        <LiveErrorBoundary>
          {/* Erro no servidor: o React manda o fallback deste trecho e o navegador tenta de novo. */}
          <Suspense fallback={<Loading />}>
            {ssr ? <KeepTyped>{children}</KeepTyped> : <ClientOnly fallback={<Loading />}>{children}</ClientOnly>}
          </Suspense>
        </LiveErrorBoundary>
      </LiveComponentsProvider>
    </ParamsProvider>
  )
}
