# Bibliotecas

Como usar no FluxStack as bibliotecas de React mais comuns: só o que é diferente daqui. A regra geral é a do guia de cada
uma para o App Router do Next: a página é do servidor, e o que tem clique ou estado fica num arquivo com `'use client'`.

**Conferidas toda semana e a cada lançamento**, nas versões do dia, com um clique no navegador, no dev e em produção
(`scripts/check-libraries.ts`, no repositório do framework): shadcn/ui, MUI, Mantine, TanStack Query, Recharts e axios. As outras rodaram uma vez, na
versão indicada, em 31/12/2026.

## Funcionam sem nada de especial

| Biblioteca | Observação |
| --- | --- |
| Tailwind 4, CSS Modules, Emotion 11 | Sass: `bun add sass` |
| Radix, motion 15 | motion direto na página: `motion/react-client` |
| react-hook-form com zod 4, SWR, zustand, jotai, date-fns, sonner | |
| TanStack Table 9 | a API mudou da 8 para a 9 |
| Recharts 3, Tiptap 3 | só em arquivo com `'use client'`; no Tiptap, `immediatelyRender: false` |
| nuqs | com `nuqs/adapters/react`, não com o do Next |

## shadcn/ui (CLI 4.24)

```bash
bunx shadcn@latest add index button dialog   # `index` traz o tema e o `utils`: faz o papel do `init`
```

- **Não rode `shadcn init`**: ele troca o `components.json` do projeto por um que grava os arquivos fora do lugar e sem
  `'use client'`.
- O `index` muda as cores do `body` em `src/index.css`. Para o tema escuro, em `pages/_layout.tsx`:
  `export const document: PageDocument = { html: { className: 'dark' } }`.
- O estilo `base-nova` usa Base UI, e não Radix: no lugar de `asChild`, `render={<Button />}`.

## MUI 9, Mantine 9 e TanStack Query 5

O provider na página ou num `_layout.tsx`, e os componentes nas telas, sem mexer no `vite.config.ts`:

```tsx
// app/client/src/pages/painel.tsx
import '@mantine/core/styles.css' // só as páginas que o importam o baixam
import { MantineProvider } from '@mantine/core'
import { Salvar } from '../components/Salvar' // 'use client'; importa Button de @mantine/core

export default function Painel() {
  return (
    <MantineProvider>
      <Salvar />
    </MantineProvider>
  )
}
```

- MUI: `bun add @mui/material @emotion/react @emotion/styled`. O tema tem funções, que não passam da página para a tela:
  crie-o com `createTheme` num arquivo com `'use client'` e importe-o na página.
- Mantine: em `pages/_layout.tsx`, `export const document: PageDocument = { html: { ...mantineHtmlProps } }`, com `mantineHtmlProps` de
  `@mantine/core`. Sem isso, o botão fica sem cor até o JavaScript carregar.
- Instalou uma delas com o `bun run dev` ligado? Reinicie-o: a página pode responder 500 ("Invalid hook call") até lá.
- TanStack Query com dados do servidor: `QueryClient`, `prefetchQuery` e `<HydrationBoundary state={dehydrate(client)}>` na
  página; `QueryClientProvider` num arquivo com `'use client'`, com `useState(() => new QueryClient())`. A página vai para o
  cache, igual para todos: dado de quem está logado se busca na tela, ou com `export const cache = false`.
- No dev, na versão 1.25 ou anterior, estas três davam "MantineProvider was not found", "No QueryClient set" ou erro de
  `export default`. Atualize, ou ponha provider e componentes no mesmo arquivo com `'use client'`.
- Pacote que não se dá bem com isso no dev: `optimizeDeps: { exclude: ['nome'] }` no `vite.config.ts`.

## axios, Better Auth e outras que fazem pedidos

Todo pedido que grava leva o token CSRF. O `fetch` já o põe sozinho, também para quem guarda o `fetch` ao ser importado. O
axios usa `XMLHttpRequest` e manda o dele, `X-XSRF-TOKEN`, aceito a partir do `@fluxstack/plugin-csrf-protection` 1.3.2. Com
um mais antigo:

```ts
axios.defaults.xsrfHeaderName = 'X-CSRF-Token'
```

**Better Auth 1.7 não conversa com o login do FluxStack**: `currentUser()`, `auth()` nas rotas e `this.$auth` nos Live
Components continuam sem saber quem entrou por ele. Escolha um dos dois. Se for ele: rota
`.all('/ba/*', ({ request }) => auth.handler(request), { parse: 'none' })`, `basePath: '/api/ba'` (o `/api/auth` é do modelo) e
tabelas com outros nomes, porque `users` e `sessions` já existem com `--db sqlite`.

## Drizzle e Prisma 7

O dev reinicia módulos, e cada cópia abriria uma conexão. Guarde o cliente:

```ts
import { processSingleton } from '@core/utils/process-singleton'

export const orm = () => processSingleton('drizzle', () => drizzle({ client: db(), schema }))
```

- **Drizzle num projeto `--db sqlite`:** use a conexão e a pasta de migrações que o projeto já tem, como em
  [Banco de dados](./database.md#drizzle-opcional). O build e o `Dockerfile` levam `app/server/db/migrations`.
- **Com outra pasta de migrações** (outro banco, ou o migrador do Prisma), ela não vai na imagem: acrescente ao `Dockerfile` uma linha
  `COPY --from=builder /app/drizzle ./drizzle`, senão a migração falha ao ligar.
- Prisma com SQLite: `bunx --bun prisma` e `@prisma/adapter-libsql`.
- A página que lê o banco no build: veja [Page & Data Cache](./page-cache.md).

## React Email

Monte o e-mail numa rota da API ou num `defineJob()`, não numa Server Action: `react-dom/server` não roda ali. A ação só põe
na fila. Veja [tarefas em segundo plano](./background-jobs.md).

## MDX

`@mdx-js/rollup` no `vite.config.ts`, com título no arquivo e código colorido: [Páginas em Markdown](./mdx.md).

## Sentry

No servidor, `@sentry/bun`, ligado ao `onError()` ([monitoramento](./monitoring.md)). No navegador, `@sentry/react`, iniciado
no topo de um arquivo com `'use client'` que esteja no `_layout.tsx`.

## Analytics e outros scripts

Use o `<Script>`, de `framework/Script`, no `_layout.tsx` da raiz: carrega uma vez, também para quem chega por um link. Um `<script>` com
código dentro só roda na primeira visita. Exemplos, inclusive o de contar cada página vista:
[Scripts de terceiros](../reference/routing.md#scripts-de-terceiros).

```tsx
<Script src="https://exemplo.com/medidor.js" strategy="lazy" />
```

## CSS-in-JS

Emotion (e o MUI, que o usa) sai com o estilo já no HTML. **styled-components pisca**: o primeiro desenho vem sem estilo. Para
código novo, CSS Modules ou Tailwind. Quem não pode trocar põe o seu arquivo no lugar do `entry.ssr.tsx` do framework:

1. copie `node_modules/fluxstack/client/framework/entry.ssr.tsx` para `app/client/src/entry.ssr.tsx`, troque `'./payload'` por
   `'@core/client/framework/payload'` e junte os estilos com o `ServerStyleSheet` dela;
2. no `vite.config.ts`, aponte para ele:

```ts
const options = rscOptions()
const ssr = resolve(rootDir, 'app/client/src/entry.ssr.tsx')
// no lugar de `.default(rscOptions())`
.default({ ...options, entries: { ...options.entries, ssr } })
```

O arquivo passa a ser seu: a cada versão nova, confira se o do framework mudou.

## Bibliotecas feitas para o Next

`next/link`, `next/navigation` e `next/image` só funcionam dentro do Next. Antes de tudo, procure o adaptador da biblioteca para
React puro. `next-themes` funciona, com `export const document: PageDocument = { html: { suppressHydrationWarning: true } }` no
`pages/_layout.tsx`.
