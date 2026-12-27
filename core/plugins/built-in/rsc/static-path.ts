/** Endereço de uma página dinâmica a partir de um item do `staticParams`. */
export interface DynamicRoute {
  /** Estilo express: `/blog/:slug`, `/docs/*`. */
  path: string
  /** Parâmetros, na ordem em que aparecem no endereço. */
  paramNames: { name: string; catchAll: boolean }[]
}

/** Codifica como o navegador faz num caminho, para a chave do cache ser a mesma. */
const encodeSegment = (value: string) =>
  encodeURIComponent(value).replace(/%(3A|40|24|2C|2B|3D|26|3B)/g, decodeURIComponent)

/** Monta o endereço de uma rota dinâmica: `/blog/:slug` + `{ slug: 'ola' }` → `/blog/ola`. */
export function staticPath(route: DynamicRoute, params: Record<string, string | string[]>): string {
  const names = route.paramNames.values()
  const path = route.path
    .split('/')
    .map((segment) => {
      if (segment !== '*' && !segment.startsWith(':')) return segment
      const { name = '', catchAll = false } = names.next().value ?? {}
      const value = params[name]
      const parts = catchAll && Array.isArray(value) ? value : [value]
      if (parts.length === 0 || !parts.every((part) => typeof part === 'string' && part !== '')) {
        throw new Error(
          `parâmetro \`${name}\` deve ser ${catchAll ? 'uma lista de textos' : 'um texto'}, veio ${JSON.stringify(value)}`,
        )
      }
      return parts.map((part) => encodeSegment(String(part))).join('/')
    })
    .join('/')
  // '.' e '..' mudariam de página ao virar URL.
  if (new URL(path, 'http://localhost').pathname !== path) throw new Error(`endereço inválido: ${path}`)
  return path
}
