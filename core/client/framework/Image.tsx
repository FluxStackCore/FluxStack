// Imagem no tamanho da tela de quem visita, sem empurrar o texto ao carregar.
//
//   import capa from './capa.jpg?image'
//   <Image src={capa} alt="Fachada da loja" priority />
//
// Do build saem versões menores em WebP (core/build/image-plugin.ts). Imagem enviada por alguém
// (`/api/uploads/...`) vai como está e precisa de `width` e `height`.
import type { ComponentProps } from 'react'

export interface ImageFile {
  src: string
  /** Vazio em dev e sem o conversor instalado. */
  srcSet: string
  width: number
  height: number
  /** Miniatura que aparece enquanto a imagem não chega. */
  blur?: string | undefined
}

type Source = { src: ImageFile; width?: number; height?: number } | { src: string; width: number; height: number }

export type ImageProps = Omit<ComponentProps<'img'>, 'src' | 'srcSet' | 'width' | 'height' | 'alt'> &
  Source & {
    /** O que a imagem mostra, para quem não a vê. Vazio se é só enfeite. */
    alt: string
    /** A maior imagem do começo da página: carrega logo. As outras esperam chegar perto da tela. */
    priority?: boolean
  }

export function Image({ src, width, height, alt, priority = false, sizes, style, ...rest }: ImageProps) {
  const file: ImageFile = typeof src === 'string' ? { src, srcSet: '', width: width ?? 0, height: height ?? 0 } : src
  const shown = width ?? (height ? Math.round((height * file.width) / file.height) : file.width)
  return (
    <img
      loading={priority ? 'eager' : 'lazy'}
      fetchPriority={priority ? 'high' : undefined}
      decoding="async"
      {...rest}
      src={file.src}
      {...(file.srcSet && { srcSet: file.srcSet, sizes: sizes ?? `(max-width: ${shown}px) 100vw, ${shown}px` })}
      width={shown}
      height={height ?? Math.round((shown * file.height) / file.width)}
      alt={alt}
      style={file.blur ? { background: `center / cover no-repeat url(${file.blur})`, ...style } : style}
    />
  )
}
