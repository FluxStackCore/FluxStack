'use client'
// O miolo do <LivePage>: a conexão Live em volta dos componentes, e cada um isolado do resto da página. A cara (o aviso
// de "conectando", a tela de um componente que quebrou) é do projeto: app/client/src/framework/LiveShell.tsx a passa.
import { Suspense, type ComponentType, type ReactNode } from 'react'
import { ClientOnly } from './ClientOnly'
import { KeepTyped } from './KeepTyped'
import { LiveConnection } from './LiveConnection'
import { ParamsProvider } from './params'
import type { RouteParams } from './route-table'

export interface LiveShellProps {
  params?: RouteParams | undefined
  ssr: boolean
  /** Componentes client dos children. Não é lido: recebê-los faz o React esperar o código deles (ver client-components). */
  preload: ComponentType[]
  children: ReactNode
}

export function LiveArea({
  params,
  ssr,
  loading,
  Boundary,
  children,
}: Omit<LiveShellProps, 'preload'> & {
  loading: ReactNode
  /** Mostra a tela de erro no lugar do componente que quebrou. */
  Boundary: ComponentType<{ children: ReactNode }>
}) {
  const live = (
    <LiveConnection>
      <Boundary>
        {/* Erro no servidor: o React manda o fallback deste trecho e o navegador tenta de novo. */}
        <Suspense fallback={loading}>
          {ssr ? <KeepTyped>{children}</KeepTyped> : <ClientOnly fallback={loading}>{children}</ClientOnly>}
        </Suspense>
      </Boundary>
    </LiveConnection>
  )
  return params ? <ParamsProvider params={params}>{live}</ParamsProvider> : live
}
