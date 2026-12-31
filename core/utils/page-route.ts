/** Quais endereços são páginas, e a forma única de cada um. Usado pelo servidor e pela navegação no navegador. */
const ASSET_EXT =
  /\.(js|mjs|ts|tsx|jsx|css|map|json|svg|png|jpe?g|gif|webp|avif|ico|woff2?|ttf|eot|wasm|txt|xml|webmanifest|pdf|zip|csv|mp3|mp4|webm|ogg|wav)$/i
/** Módulos do Vite: `/@vite/client`, `/@fs/...`. */
const VITE_PREFIX = '/@'
const PASSTHROUGH = ['/src', '/node_modules', '/api', '/swagger', '/__plugins']

function isPassthrough(path: string): boolean {
  return path.startsWith(VITE_PREFIX) || PASSTHROUGH.some((prefix) => path === prefix || path.startsWith(`${prefix}/`))
}

export function isPageRoute(path: string): boolean {
  return !ASSET_EXT.test(path) && !isPassthrough(path)
}

/** `/tags/next.js`: tem cara de arquivo, mas é página se houver uma rota para ele. Só o servidor sabe. */
export function mayBePage(path: string): boolean {
  return ASSET_EXT.test(path) && !isPassthrough(path) && !path.startsWith('/assets/')
}

/** Codifica um trecho do caminho como o navegador faz. */
export const encodeSegment = (value: string) =>
  encodeURIComponent(value).replace(/%(3A|40|24|2C|2B|3D|26|3B)/g, decodeURIComponent)

/** Endereço sem nada a codificar nem a decodificar. É o caso comum, e cada link de cada página passa por aqui. */
const PLAIN = /^[\w\-.~!*'():@$,+=&;/]*$/

/**
 * A mesma escrita para todas as formas de um endereço: `/preços` e `/pre%c3%a7os` → `/pre%C3%A7os`.
 * `%2F` continua `%2F`: não vira separador. null se a codificação estiver quebrada.
 */
export function canonicalPath(path: string): string | null {
  if (PLAIN.test(path)) return path
  try {
    return path
      .split('/')
      .map((part) => encodeSegment(decodeURIComponent(part)))
      .join('/')
  } catch {
    return null
  }
}

/**
 * O caminho de uma página, numa escrita só e sem a barra do fim. null se nenhuma página o atende: codificação
 * quebrada ou disfarçada (`/%61dmin`). O roteador e o `proxy` (core/server/proxy.ts) usam esta mesma função.
 */
export function pagePath(path: string): string | null {
  return undisguisedPath(path) === null ? (canonicalPath(path)?.replace(/([^/])\/$/, '$1') ?? null) : null
}

/** Letras, números e `-._~` escritos como código: `/%61dmin`. Nenhum navegador escreve assim. */
const DISGUISED = /%(?:3\d|4[1-9a-f]|5[\daf]|6[1-9a-f]|7[\dae]|2[de])/gi

/**
 * `/%61dmin` → `/admin`; null se não há o que desfazer. Um proxy que protege `/admin` pode não reconhecer
 * a outra escrita, então ela nunca mostra a página: só leva ao endereço normal.
 */
export function undisguisedPath(path: string): string | null {
  const plain = path.replace(DISGUISED, decodeURIComponent)
  // Uma barra só no começo: `//site.com` levaria a outro site.
  return plain === path ? null : plain.replace(/^\/+/, '/')
}
