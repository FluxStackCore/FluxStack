'use client'
// Parte client do LivePage: o que aparece enquanto conecta e a tela de um componente que quebrou. Estes dois são seus.
// A conexão vem do framework. Use <LivePage>, não este componente direto.
import { LiveArea, type LiveShellProps } from '@core/client/framework/LiveArea'
import { LiveErrorBoundary } from '../components/LiveErrorBoundary'

function Loading() {
  return (
    <div className="flex w-full items-center justify-center rounded-lg border border-white/10 bg-white/[0.02] p-12 text-sm text-gray-400">
      <span className="mr-2 inline-block h-3 w-3 animate-pulse rounded-full bg-theme" />
      Conectando ao Live…
    </div>
  )
}

export function LiveShell({ params, ssr, children }: LiveShellProps) {
  return (
    <LiveArea params={params} ssr={ssr} loading={<Loading />} Boundary={LiveErrorBoundary}>
      {children}
    </LiveArea>
  )
}
