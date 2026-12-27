# Routing — file-based (RSC)

> ⚠️ **CORRIGIDO em 2026-06-09.** A versão anterior deste arquivo dizia "React Router v7"
> — isso está **errado** para o FluxStack atual (v1.23.0). O roteamento real é
> **file-based via RSC**. React Router (`App.tsx`/`main.tsx`) é **legado/dead code**
> quando RSC está ligado (o padrão). Fonte de verdade:
> [`../../specs/02-frontend-rsc.md`](../../specs/02-frontend-rsc.md).

## Como funciona (real)

FluxStack usa **roteamento file-based** dirigido por **React Server Components**
(`@vitejs/plugin-rsc`). RSC é o modo padrão: `RSC_ENABLED !== 'false'`
(`vite.config.ts:17`).

- Descoberta: `app/client/src/framework/routes.ts` lê `pages/*.tsx` via `import.meta.glob`.
- Convenção de nomes:
  - `index.tsx` → `/`
  - `about.tsx` → `/about`
  - `[slug].tsx` → `/:slug`
  - `[...rest].tsx` → `/*`
- A rota mais específica vence (fixa, depois `[param]`, depois `[...resto]`); o server component recebe `{ params }`.
- Arquivos em PascalCase e qualquer arquivo ou pasta com `_` na frente não viram rota.
- Navbar (`RscNav.tsx`) é gerada automaticamente das rotas descobertas.
- Navegação sem recarregar via `RscLink` (ver "Navegação").

## Adicionar uma rota

1. Crie `app/client/src/pages/minha-pagina.tsx` exportando o componente (server por
   padrão; adicione `'use client'` só se precisar de interatividade local/Live).
2. Pronto — a rota `/minha-pagina` é descoberta automaticamente. Não edite `App.tsx`.

A página pode ser `async` e buscar dados direto:

```tsx
// pages/posts/[slug].tsx
import { notFound, redirect } from '../../framework/control-flow'
import type { PageProps, RouteParams } from '../../framework/routes'

export const title = async ({ slug }: RouteParams) => (await findPost(slug))?.title ?? 'Post'
export const description = 'Texto fixo ou função dos params'

export default async function Post({ params }: PageProps) {
  const post = await findPost(params.slug)
  if (!post) notFound()                 // 404 com o `_not-found.tsx` mais próximo
  if (post.movedTo) redirect(post.movedTo) // 307; permanente: redirect(url, 308)
  return <article>{post.body}</article>
}
```

`title` em texto fixo também é o nome no menu (`export const nav = 'Outro'` muda, `nav = false` esconde).
Não chame `notFound()`/`redirect()` dentro de um `try` que engula o erro.

## Telas especiais

Valem para a pasta onde estão e para as de dentro. Exemplo real em `pages/blog/_not-found.tsx`.

| Arquivo | Recebe | Quando aparece |
|---|---|---|
| `_layout.tsx` | `{ children, params }` | Moldura. Aninham da raiz até a página e continuam montados na navegação |
| `_loading.tsx` | nada | Enquanto a página `async` não fica pronta |
| `_error.tsx` | `{ error, reset }` | Erro no servidor ou no navegador. Precisa de `'use client'`. `reset()` busca a página de novo |
| `_not-found.tsx` | `{ params }` | `notFound()` ou endereço inexistente abaixo da pasta |

```tsx
// pages/_error.tsx
'use client'
import type { ErrorPageProps } from '../framework/routes'

export default function ErrorPage({ error, reset }: ErrorPageProps) {
  return <p>{error.message} (código {error.digest}) <button onClick={reset}>Tentar de novo</button></p>
}
```

- Erro no próprio `_layout.tsx` é tratado pelo `_error.tsx` da pasta de cima.
- Em produção `error.message` é genérica. O erro completo vai para o log do servidor com o mesmo `digest`.
- **Status HTTP:** 404, 500 e 307 saem corretos quando acontecem antes do envio. Com `_loading.tsx` (ou dentro
  de um `<Suspense>`), o envio começa antes: o status fica 200 e o navegador mostra a tela ou segue o redirect.

## Envio aos poucos

O que está pronto sai na hora; a parte lenta chega depois, na mesma resposta. Basta separá-la num
`<Suspense>` (ou usar `_loading.tsx` para a página inteira):

```tsx
<h1>Painel</h1>
<Suspense fallback={<p>Carregando vendas…</p>}><Vendas /></Suspense>
```

Vale também na primeira visita de uma página cacheável, que é enviada e guardada ao mesmo tempo. Página cujo
render teve erro não é guardada. Com proxy na frente, desligue o buffer dele (o nginx já é avisado por header).

## Navegação

`RscLink` busca `<caminho>.rsc` e troca só o conteúdo. Cuida de query, hash, voltar/avançar e rolagem.
Uma navegação nova cancela a anterior. Se a busca falhar, a página abre pelo carregamento normal.

`RscLink` busca a página antes do clique: mouse parado no link, foco ou toque. A cópia vale 30 s e uma navegação,
com até 20 guardadas. Não busca links externos, endereços que não são páginas nem com economia de dados ligada.
Use `prefetch={false}` quando só abrir a página já tem efeito (ex.: `/sair`) ou é caro.

Em código client: `navigate('/x')`, `navigate('/x', { replace: true })` e `refresh()`, de `framework/navigation`.

## Páginas com Live Components

Envolva com `LivePage` (faz `ClientOnly` + `ParamsProvider` + `LiveComponentsProvider`):
Live Components são `'use client'` e **deferidos no SSR** (renderizá-los no server
quebra hooks — segunda cópia de React). A conexão WebSocket é mantida viva por um
keep-alive root separado da navegação.

## Modo SPA (sem RSC)

`RSC_ENABLED=false` desliga o RSC. Nesse modo o React Router (`App.tsx`) volta a ser
relevante — mas o caminho suportado/padrão é o RSC file-based acima.
