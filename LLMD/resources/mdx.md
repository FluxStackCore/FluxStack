# Páginas em Markdown (MDX)

Para documentação, blog e termos: texto em Markdown que aceita componentes, com título e descrição no começo do arquivo e código
colorido no build. Nada disso vai como JavaScript para o navegador. Só com páginas RSC (o padrão).

Um `.mdx` em `pages/` não vira página. Os textos ficam em outra pasta, e uma página só mostra todos.

## Ligar

```bash
bun add -d @mdx-js/rollup remark-frontmatter remark-mdx-frontmatter @shikijs/rehype
```

```ts
// vite.config.ts
import mdx from '@mdx-js/rollup'
import rehypeShiki from '@shikijs/rehype'
import remarkFrontmatter from 'remark-frontmatter'
import remarkMdxFrontmatter from 'remark-mdx-frontmatter'

plugins: [
  // ...
  {
    enforce: 'pre', // antes do react()
    ...mdx({
      remarkPlugins: [remarkFrontmatter, remarkMdxFrontmatter],
      rehypePlugins: [[rehypeShiki, { theme: 'github-dark' }]],
    }),
  },
  react(),
]
```

```ts
// app/client/src/vite-env.d.ts, na primeira linha e no fim
/// <reference types="mdx" />

declare module '*.mdx' {
  export const frontmatter: { title: string; description?: string }
}
```

## Uma página para todos os textos

```mdx
---
title: Comece aqui
description: Do zero ao primeiro site
---

import { Aviso } from '../Aviso'

# Comece aqui

<Aviso>Precisa do Bun.</Aviso>
```

```tsx
// app/client/src/pages/docs/[...slug].tsx: content/docs/guia/paginas.mdx → /docs/guia/paginas
import type { MDXProps } from 'mdx/types'
import type { ComponentType } from 'react'
import { notFound } from '../../framework/control-flow'
import type { PageProps, RouteParams } from '../../framework/routes'
import { RscLink } from '../../framework/RscLink'

interface Doc {
  default: ComponentType<MDXProps>
  frontmatter: { title: string; description?: string }
}
type Params = RouteParams<'docs/[...slug]'>

const FOLDER = '../../content/docs/'
const docs = import.meta.glob<Doc>('../../content/docs/**/*.mdx', { eager: true }) // o caminho precisa ser texto fixo
const find = ({ slug }: Params) => docs[`${FOLDER}${slug.join('/')}.mdx`]

export const title = (params: Params) => find(params)?.frontmatter.title ?? 'Documentação'
export const description = (params: Params) => find(params)?.frontmatter.description ?? ''
export const cache = { tags: ['docs'] } // sai pronta do build e não vence
export const staticParams = Object.keys(docs).map((file) => ({
  slug: file.slice(FOLDER.length, -'.mdx'.length).split('/'),
}))

export default function DocPage({ params }: PageProps<'docs/[...slug]'>) {
  const doc = find(params) ?? notFound()
  return (
    <article>
      <doc.default components={{ a: ({ href = '', ...props }) => <RscLink href={href} {...props} /> }} />
    </article>
  )
}
```

`components` troca as tags do Markdown pelas suas: aqui, os links navegam sem recarregar. O menu sai da mesma lista `docs`.

## Uma página solta

```tsx
// app/client/src/pages/termos.tsx
import Text, { frontmatter } from '../content/termos.mdx'

export const { title } = frontmatter

export default function Terms() {
  return <Text />
}
```

## Bom saber

- No dev, salvar o `.mdx` atualiza a tela, sem perder o que foi digitado nela.
- Botão, formulário ou Live Component dentro do texto: importe de um arquivo `'use client'`, como em qualquer página do servidor.
- O Tailwind tira o estilo de títulos e listas. Estilize pelo `components`, ou com o `@tailwindcss/typography` (`className="prose"`).
- O texto pode rodar código, por ser MDX. Não use para o que vem de quem visita.
