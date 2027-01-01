import { Children, isValidElement, type ComponentType, type ReactNode } from 'react'

const CLIENT_REFERENCE = Symbol.for('react.client.reference')

/**
 * Componentes client escritos dentro da página. Passados como prop, o React só
 * renderiza a LiveShell com o código deles carregado; sem isso, a 1ª visita após
 * ligar o servidor poderia mandar o placeholder antes do conteúdo.
 */
export function clientComponents(node: ReactNode, found = new Set<ComponentType>()): ComponentType[] {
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
