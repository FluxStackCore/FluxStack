// LivePage — wrapper de página que usa Live Components.
//
// Esconde a cerimônia: cabeçalho + conexão Live + params. O dev só escreve
// <LivePage><MeuDemoLive/></LivePage>: o HTML já sai com o estado inicial
// (defaultState + initialState) e, no navegador, o componente conecta e assume o
// estado do servidor. A conexão é única e continua entre as páginas (./LiveConnection.tsx).
//
// Se o demo quebrar no servidor, só ele vira placeholder; o navegador tenta de
// novo. Para um componente que não suporta SSR, use <LivePage ssr={false}>.
import { Children, isValidElement, type ComponentType, type ReactNode } from 'react'
import { LiveShell } from './LiveShell'
import type { RouteParams } from './routes'

const CLIENT_REFERENCE = Symbol.for('react.client.reference')

/**
 * Componentes client escritos dentro da página. Passados como prop, o React só
 * renderiza a LiveShell com o código deles carregado; sem isso, a 1ª visita após
 * ligar o servidor poderia mandar o placeholder antes do conteúdo.
 */
function clientComponents(node: ReactNode, found = new Set<ComponentType>()): ComponentType[] {
  Children.forEach(node, (child) => {
    if (!isValidElement<{ children?: ReactNode }>(child)) return
    const { type } = child
    if (typeof type === 'function' && '$$typeof' in type && type.$$typeof === CLIENT_REFERENCE) {
      found.add(type as ComponentType)
    }
    clientComponents(child.props.children, found)
  })
  return [...found]
}

export function LivePage({
  title,
  description,
  params = {},
  ssr = true,
  children,
}: {
  title?: string
  description?: string
  /** params da rota — repasse o `params` que a página recebeu, p/ useParams() funcionar */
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
            {description && <p className="mt-1 text-sm text-gray-500">{description}</p>}
          </div>
        )}
        <LiveShell params={params} ssr={ssr} preload={ssr ? clientComponents(children) : []}>
          {children}
        </LiveShell>
      </div>
    </div>
  )
}
