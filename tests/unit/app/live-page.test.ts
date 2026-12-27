// LivePage no servidor: children no HTML, e um demo quebrado não derruba a página.
import { createElement, type ComponentType, type ReactNode } from 'react'
import { renderToReadableStream } from 'react-dom/server.edge'
import { expect, it } from 'vitest'
import { LivePage } from '@client/src/framework/LivePage'

const Works = () => createElement('p', null, 'conteúdo do demo')
const Breaks = () => {
  throw new Error('usa window no render')
}
const page = (view: ComponentType, ssr?: boolean): ReactNode =>
  createElement(
    'main',
    null,
    createElement(LivePage, { title: 'Título', ...(ssr === undefined ? {} : { ssr }), children: createElement(view) }),
    createElement('footer', null, 'rodapé'),
  )

async function html(node: ReactNode) {
  const errors: unknown[] = []
  const stream = await renderToReadableStream(node, {
    onError: (e) => {
      errors.push(e)
    },
  })
  return { out: await new Response(stream).text(), errors }
}

it('renderiza os children no servidor por padrão', async () => {
  const { out, errors } = await html(page(Works))
  expect(out).toContain('conteúdo do demo')
  expect(out).not.toContain('Conectando ao Live')
  expect(errors).toEqual([])
})

it('ssr={false} mantém o placeholder', async () => {
  const { out, errors } = await html(page(Breaks, false))
  expect(out).toContain('Conectando ao Live')
  expect(errors).toEqual([])
})

it('demo que quebra vira placeholder; o resto da página sai', async () => {
  const { out, errors } = await html(page(Breaks))
  expect(out).toContain('Título')
  expect(out).toContain('rodapé')
  expect(out).toContain('Conectando ao Live')
  expect(errors).toHaveLength(1)
})
