// LivePage — wrapper de página que usa Live Components.
//
// Este arquivo e o LiveShell.tsx são seus: mude a aparência à vontade. Os outros desta pasta só apontam para o
// framework.
//
// Esconde a cerimônia: cabeçalho + conexão Live. O dev só escreve
// <LivePage><MeuDemoLive/></LivePage>: o HTML já sai com o estado inicial
// (defaultState + initialState) e, no navegador, o componente conecta e assume o
// estado do servidor. A conexão é única e continua entre as páginas (./LiveConnection.tsx).
//
// Se o demo quebrar no servidor, só ele vira placeholder; o navegador tenta de
// novo. Para um componente que não suporta SSR, use <LivePage ssr={false}>.
import type { ReactNode } from 'react'
import { clientComponents } from '@core/client/framework/client-components'
import { LiveShell } from './LiveShell'
import type { RouteParams } from './routes'

export function LivePage({
  title,
  description,
  params,
  ssr = true,
  children,
}: {
  title?: string
  description?: string
  /** Só para trocar o que useParams() devolve aqui dentro; os da rota ele já conhece. */
  params?: RouteParams
  /** `false`: os children só renderizam no navegador (o HTML traz um placeholder). */
  ssr?: boolean
  children: ReactNode
}) {
  return (
    <div className="relative min-h-[calc(100vh-57px)] px-4 py-10">
      <div className="absolute inset-0 app-grid-bg opacity-70" />
      <div className="relative z-10 mx-auto flex max-w-7xl flex-col gap-6">
        {title && (
          <div>
            <h1 className="text-3xl font-semibold text-white">{title}</h1>
            {description && <p className="mt-1 text-sm text-gray-400">{description}</p>}
          </div>
        )}
        <LiveShell {...(params && { params })} ssr={ssr} preload={ssr ? clientComponents(children) : []}>
          {children}
        </LiveShell>
      </div>
    </div>
  )
}
