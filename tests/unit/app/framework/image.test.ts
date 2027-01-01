import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { Image, type ImageProps } from '@core/client/framework/Image'

const html = (props: ImageProps) => renderToStaticMarkup(createElement(Image, props))
const capa = { src: '/a-1920.webp', srcSet: '/a-640.webp 640w, /a-1920.webp 1920w', width: 1920, height: 960 }

it('imagem do projeto: larguras, medidas proporcionais e carregamento só perto da tela', () => {
  const out = html({ src: capa, alt: 'Loja', width: 800 })
  for (const part of [
    'loading="lazy"',
    'srcSet="/a-640.webp 640w, /a-1920.webp 1920w"',
    'sizes="(max-width: 800px) 100vw, 800px"',
    'width="800" height="400"',
    'alt="Loja"',
  ]) {
    expect(out).toContain(part)
  }
})

it('priority carrega logo; `sizes` e `loading` de quem usa valem', () => {
  expect(html({ src: capa, alt: '', priority: true })).toMatch(/loading="eager" fetchPriority="high"/)
  expect(html({ src: capa, alt: '', sizes: '50vw' })).toContain('sizes="50vw"')
})

it('endereço em texto vai como está, e o tipo exige as medidas', () => {
  const out = html({ src: '/api/uploads/x.png', alt: '', width: 300, height: 200 })
  expect(out).toContain('src="/api/uploads/x.png"')
  expect(out).not.toContain('srcSet')
  // @ts-expect-error falta width e height
  html({ src: '/api/uploads/x.png', alt: '' })
})
