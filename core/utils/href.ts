/**
 * O endereço de um link, conferido pelo TypeScript: `/sobr`, sem página, é erro no editor, no `dev` e no `build`.
 *
 * Os endereços vêm de `.fluxstack/routes.d.ts`, gerado a partir de `pages/` (ver core/build/route-types.ts). Sem o
 * arquivo, `Href` é `string`. Endereço que só se conhece ao rodar: `vindoDoBanco as Href`.
 */
declare global {
  /** Preenchido pelo arquivo gerado. */
  interface FluxStackPages {}
}

/** Arquivos de `public/`, e o que o servidor responde fora das páginas. */
type FileType =
  | ('pdf' | 'zip' | 'csv' | 'xml' | 'txt' | 'json' | 'webmanifest')
  | ('svg' | 'png' | 'jpg' | 'jpeg' | 'webp' | 'avif' | 'gif' | 'ico' | 'mp3' | 'mp4' | 'webm')
type NotAPage =
  | `http://${string}`
  | `https://${string}`
  | `mailto:${string}`
  | `tel:${string}`
  | `#${string}`
  | `?${string}`
  | `/api/${string}`
  | '/swagger'
  | `/${string}.${FileType}`

export type Href = FluxStackPages extends { path: infer Page extends string }
  ? Page | `${Page}?${string}` | `${Page}#${string}` | NotAPage
  : string
