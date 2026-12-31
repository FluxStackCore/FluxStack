# Vindo do Next.js

Para quem conhece o App Router do Next e quer saber onde cada coisa fica no FluxStack. O código dos dois lados faz a mesma
coisa: um catálogo de produtos. FluxStack 1.26; Next 16.

Os exemplos do lado FluxStack foram rodados num projeto criado e são conferidos pelos tipos a cada mudança do framework
(as cópias ficam em `tests/fixtures/vindo-do-next/`, no repositório do framework). Os do lado Next foram conferidos pelos tipos
contra o Next 16, não executados.

## A diferença que mais pega

**No FluxStack a página é igual para todos e fica em cache**, por 60 segundos ou até um `revalidateTag`.

No Next, a página que lê `cookies()`, `headers()` ou `searchParams` vira dinâmica sozinha. Aqui é você quem diz: ler cookie,
login ou `?busca=` no render exige `export const cache = false` na página. Sem isso, `currentUser()` e `pageRequest()` lançam
erro, em vez de guardar a página com o nome de alguém.

## O que não existe aqui

Antes de migrar, confira se você depende de algo desta lista.

| No Next                                        | Aqui                                                                                         |
| ---------------------------------------------- | -------------------------------------------------------------------------------------------- |
| Roda em Node.js, em Edge e sem servidor        | **Só Bun, e um servidor que fica ligado.** Não cabe em hospedagem sem servidor (Vercel, Lambda) |
| Várias instâncias atrás de um balanceador      | **Um servidor é o que tem suporte.** Vários, com Redis, é experimental, e as salas não cruzam instâncias |
| `proxy.ts` (`middleware.ts` até o Next 15)     | **Ainda não há um lugar só para regras de pedido.** Redirecionar e pôr cabeçalhos é com um plugin ([abaixo](#middleware)); proteger uma página é na página |
| Links conferidos pelos tipos (`typedRoutes`)   | **Ainda não.** `href` é texto: um link para uma página que não existe só aparece ao clicar. Os `params` da página têm tipo |
| Framework em `node_modules`, atualizado com `npm update` | **O framework é copiado para o projeto**, em `core/`. Atualizar é um merge, feito por `bun run cli upgrade`; o que você mudou em `core/` vira conflito |
| Rotas paralelas (`@modal`) e interceptadas     | Não há. Um client component para o modal                                                     |
| Imagem convertida na hora do pedido            | Conversão no build, só das imagens do repositório. As enviadas por alguém vão como estão     |
| `next/font`                                    | A fonte servida pelo site, com `@fontsource`: [Fontes](../reference/routing.md#fontes)       |
| `opengraph-image.tsx`, imagem gerada por código | Não há. `openGraph.image` aponta para um arquivo                                             |
| `searchParams` como prop da página             | `pageRequest().searchParams`, numa página com `cache = false`; numa tela client, `useSearchParams()` |
| Bibliotecas feitas para o Next (`next/*`)      | Não rodam. Procure o adaptador da biblioteca que não é do Next: [Bibliotecas](../resources/libraries.md) |

## O que muda de nome

| Next                                                      | FluxStack                                                                  |
| --------------------------------------------------------- | -------------------------------------------------------------------------- |
| `app/produtos/page.tsx`                                   | `app/client/src/pages/produtos/index.tsx` (ou `pages/produtos.tsx`)         |
| `app/produtos/[id]/page.tsx`                              | `pages/produtos/[id].tsx`                                                  |
| `layout.tsx`, `loading.tsx`, `error.tsx`, `not-found.tsx` | `_layout.tsx`, `_loading.tsx`, `_error.tsx`, `_not-found.tsx`              |
| `<html>` e `<body>` no layout raiz                        | `export const document`, em `pages/_layout.tsx`                            |
| pasta `(grupo)`                                           | igual                                                                      |
| `params` é uma `Promise`                                  | `params` já vem pronto, e com tipo: `PageProps<'produtos/[id]'>`           |
| `generateMetadata`, `export const metadata`               | `export const metadata` (objeto ou função dos `params`)                    |
| `generateStaticParams`                                    | `export const staticParams`                                                |
| `<Link>`                                                  | `<RscLink>`, de `framework/RscLink`                                        |
| `useRouter().push('/x')`, `.refresh()`                    | `navigate('/x')` e `refresh()`, de `framework/navigation`                  |
| `usePathname()`, `useParams()`, `useSearchParams()`       | os mesmos nomes, de `framework/address`                                    |
| `<Image>` de `next/image`                                 | `<Image>` de `framework/Image`, com `import foto from './foto.jpg?image'`  |
| `<Script>` de `next/script`                               | `<Script>` de `framework/Script`                                           |
| `'use cache'` + `cacheTag('x')`                           | `cached(fn, { key, tags })`                                                |
| `updateTag('x')`, `revalidateTag('x', 'max')`             | `await revalidateTag('x')`                                                 |
| `cookies()`, `headers()` no render                        | `pageRequest()`, numa página com `cache = false`                           |
| `cookies().set()` numa action                             | `actionRequest().cookies.set()`                                            |
| `app/api/produtos/route.ts`                               | rota do Elysia em `app/server/routes/`, chamada com tipos pelo `api`       |
| `after()`                                                 | `after()`, de `@server/background`                                         |
| `sitemap.ts`, `robots.ts`                                 | já existem; endereços a mais com `addSitemapPaths()`                       |
| `instrumentation.ts`                                      | `onError()`, de `@core/server/monitoring`                                  |
| `next.config.ts`, `process.env`                           | `config/`, lido do `.env` e conferido ao ligar                             |

## O que só existe aqui

| No FluxStack                                           | No Next seria                              |
| ------------------------------------------------------ | ------------------------------------------ |
| Tempo real (`LiveComponent`, salas)                    | Um serviço de WebSocket à parte            |
| Tarefas com fila, nova tentativa e cron (`defineJob`)  | Um serviço de fila ou o cron da plataforma |
| Cliente da API com tipos (`api.produtos.get()`)        | `fetch` com tipos à mão, ou tRPC           |
| Login, sessão e limite de tentativas                   | Uma biblioteca de auth                     |
| Documentação da API em `/swagger`                      | Uma biblioteca                             |
| Banco SQLite com migrações (`--db sqlite`)             | Um ORM e um banco à parte                  |

## Rotas e layouts

```tsx
// Next: app/produtos/layout.tsx
import Link from 'next/link'
import type { ReactNode } from 'react'

export default function ProdutosLayout({ children }: { children: ReactNode }) {
  return (
    <section>
      <Link href="/produtos">Produtos</Link>
      {children}
    </section>
  )
}
```

```tsx
// FluxStack: app/client/src/pages/produtos/_layout.tsx
import { RscLink } from '../../framework/RscLink'
import type { LayoutProps } from '../../framework/routes'

export default function ProdutosLayout({ children }: LayoutProps) {
  return (
    <section>
      <RscLink href="/produtos">Produtos</RscLink>
      {children}
    </section>
  )
}
```

A página dinâmica:

```tsx
// Next: app/produtos/[id]/page.tsx
import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { getProducts } from '@/lib/produtos'
import { RenameForm } from './rename-form'

type Props = { params: Promise<{ id: string }> }

const find = async (id: string) => (await getProducts()).find((product) => product.id === id)

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return { title: (await find((await params).id))?.name ?? 'Produto' }
}
export const generateStaticParams = async () => (await getProducts()).map(({ id }) => ({ id }))

export default async function Produto({ params }: Props) {
  const product = await find((await params).id)
  if (!product) notFound()
  return (
    <article>
      <h1>{product.name}</h1>
      <RenameForm id={product.id} />
    </article>
  )
}
```

```tsx
// FluxStack: app/client/src/pages/produtos/[id].tsx
import { getProducts } from '@server/services/produtos'
import { notFound } from '../../framework/control-flow'
import type { Metadata, PageProps, RouteParams } from '../../framework/routes'
import { RenameForm } from './RenameForm'

type Params = RouteParams<'produtos/[id]'> // { id: string }, tirado do nome do arquivo

const find = async (id: string) => (await getProducts()).find((product) => product.id === id)

export const metadata = async ({ id }: Params): Promise<Metadata> => ({ title: (await find(id))?.name ?? 'Produto' })
export const staticParams = async () => (await getProducts()).map(({ id }) => ({ id }))

export default async function Produto({ params }: PageProps<'produtos/[id]'>) {
  const product = await find(params.id)
  if (!product) notFound()
  return (
    <article>
      <h1>{product.name}</h1>
      <RenameForm id={product.id} />
    </article>
  )
}
```

Arquivo com maiúscula no começo (`RenameForm.tsx`) ou com `_` na frente não vira rota: pode ficar ao lado da página.

## Dados e cache

```ts
// Next: lib/produtos.ts (pede `cacheComponents: true` no next.config.ts)
import { cacheTag } from 'next/cache'

export async function getProducts() {
  'use cache'
  cacheTag('products')
  return db.products.all()
}
```

```ts
// FluxStack: app/server/services/produtos.ts
import { cached, revalidateTag } from '@server/cache'

export interface Product {
  id: string
  name: string
  price: number
}

// No lugar do seu banco.
const products: Product[] = [
  { id: '1', name: 'Caneca', price: 39 },
  { id: '2', name: 'Camiseta', price: 89 },
]

export const getProducts = cached(async () => products, { key: 'products', tags: ['products'] })

export async function renameProduct(id: string, name: string): Promise<void> {
  const product = products.find((item) => item.id === id)
  if (product) product.name = name
  await revalidateTag('products') // descarta o dado e toda página que o leu
}
```

- A página herda as tags dos dados que leu: não é preciso marcar a página.
- Prazo em vez de tag: `cached(fn, { key, revalidate: 120 })`, ou na página `export const cache = { revalidate: 120 }`.
- O que `cached` guarda é de todos. Dado de uma pessoa: passe o id como argumento, para entrar na chave.
- Declarar `export const cache = { tags }` na página faz a cópia servir também a quem está logado. Sem declarar, quem está
  logado recebe um render novo a cada visita, com o mesmo conteúdo.

## Server Actions

A action é igual nos dois: `'use server'`, `useActionState`, `<form action>`. Muda o que vem pronto.

```ts
// Next: app/produtos/[id]/actions.ts
'use server'
import { updateTag } from 'next/cache'
import { cookies } from 'next/headers'
import { renameProduct } from '@/lib/produtos'

export async function rename(_state: { error?: string }, form: FormData): Promise<{ error?: string }> {
  if (!(await cookies()).has('session')) return { error: 'Entre na sua conta.' } // a sua conferência de login
  const name = String(form.get('name') ?? '')
  if (name.length < 2) return { error: 'Informe o nome.' } // em geral com zod
  await renameProduct(String(form.get('id')), name)
  updateTag('products')
  return {}
}
```

```ts
// FluxStack: app/client/src/pages/produtos/actions.ts
'use server'
import { parseInput, t } from '@server/action'
import { currentUser } from '@server/auth/action'
import { renameProduct } from '@server/services/produtos'

const Rename = t.Object({ id: t.String(), name: t.String({ minLength: 2, error: 'Informe o nome.' }) })

export async function rename(_state: { error?: string }, form: FormData): Promise<{ error?: string }> {
  if (!(await currentUser())) return { error: 'Entre na sua conta.' }
  const input = parseInput(Rename, form)
  if (!input.ok) return { error: input.errors.name ?? 'Dados inválidos.' }
  await renameProduct(input.data.id, input.data.name) // já chama revalidateTag
  return {}
}
```

O formulário é o mesmo arquivo nos dois:

```tsx
// FluxStack: app/client/src/pages/produtos/RenameForm.tsx
'use client'
import { useActionState } from 'react'
import { rename } from './actions'

export function RenameForm({ id }: { id: string }) {
  const [state, action, pending] = useActionState(rename, {})
  return (
    <form action={action}>
      <input type="hidden" name="id" value={id} />
      <input name="name" aria-label="Nome" />
      <button disabled={pending}>Renomear</button>
      {state.error && <p role="alert">{state.error}</p>}
    </form>
  )
}
```

Nos dois a action é um endpoint público: confira login e entrada dentro dela.

## Cookies, headers e login

```tsx
// Next: app/conta/page.tsx
import { cookies, headers } from 'next/headers'
import { redirect } from 'next/navigation'

export default async function Conta() {
  const jar = await cookies()
  if (!jar.has('session')) redirect('/entrar')
  return <p>Tema: {jar.get('tema')?.value ?? 'claro'}. Idioma: {(await headers()).get('accept-language')}</p>
}
```

```tsx
// FluxStack: app/client/src/pages/conta.tsx
import { currentUser, pageRequest } from '@server/page'
import { redirect } from '../framework/control-flow'

export const cache = false // montada para cada pessoa

export default async function Conta() {
  const user = await currentUser()
  if (!user) redirect('/entrar')
  const { cookies, headers } = pageRequest() // também: searchParams, url, ip
  return (
    <p>
      Olá, {user.toJSON().name}. Tema: {cookies.get('tema') ?? 'claro'}. Idioma: {headers.get('accept-language')}
    </p>
  )
}
```

Gravar cookie, nos dois, só numa action: `(await cookies()).set('tema', 'escuro')` no Next,
`actionRequest().cookies.set('tema', 'escuro')` aqui (de `@server/action`).

Só um pedaço da página é da pessoa, como o nome no menu? Deixe a página em cache e peça esse pedaço no navegador, com
`useSessionUser()`. Ela abre mais rápido.

O projeto com os exemplos traz a tela `/entrar`. No projeto `--empty` ela não vem: o [tutorial](./tutorial.md#6-contas) mostra
uma em três arquivos.

## Imagens

```tsx
// Next
import Image from 'next/image'
import capa from './capa.jpg'
<Image src={capa} alt="Fachada da loja" priority />
```

```tsx
// FluxStack (uma vez no projeto: bun add -d sharp)
import { Image } from '../framework/Image'
import capa from './capa.jpg?image'
<Image src={capa} alt="Fachada da loja" priority />
```

O build gera os tamanhos menores em WebP. Não há conversão na hora do pedido: imagem de fora do repositório (enviada por
alguém, de outro site) sai como está, e o tipo pede `width` e `height`.

## Middleware

Não há, ainda, um arquivo como o `proxy.ts`. O que ele costuma fazer se divide assim:

| No `proxy.ts`                    | Aqui                                                                |
| -------------------------------- | ------------------------------------------------------------------- |
| Redirecionar endereços antigos   | Um plugin com `onBeforeRoute`, como abaixo                          |
| Barrar quem não entrou           | Na página (`cache = false` e `currentUser()`) e em cada action      |
| Proteger rotas da API            | `.use(auth())`, de `@server/auth`, no grupo de rotas                |
| Idioma pelo endereço             | Já vem: [vários idiomas](../resources/i18n.md)                      |
| Cabeçalhos de segurança          | Já vêm; mudam pelo `.env` (`SECURITY_*`)                            |

```ts
// Next 16: proxy.ts
import { NextResponse, type NextRequest } from 'next/server'

export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl
  return NextResponse.redirect(new URL(pathname.replace('/antigo/', '/produtos/'), request.url), 308)
}
export const config = { matcher: '/antigo/:path*' }
```

```ts
// FluxStack: app/server/enderecos-antigos.ts
import type { Plugin } from '@core/plugins/types'

export const enderecosAntigos: Plugin = {
  name: 'enderecos-antigos',
  priority: 'highest', // antes das páginas
  onBeforeRoute: (ctx) => {
    if (!ctx.path.startsWith('/antigo/')) return
    ctx.handled = true
    ctx.response = Response.redirect(new URL(ctx.path.replace('/antigo/', '/produtos/'), ctx.request.url), 308)
  },
}
```

Em `app/server/index.ts`, registre-o junto dos outros: `.use(enderecosAntigos)`.

## Rotas da API

```ts
// Next: app/api/produtos/route.ts
export async function GET() {
  return Response.json({ success: true, products: await getProducts() })
}
```

```ts
// FluxStack: app/server/routes/produtos.routes.ts
import { Elysia, t } from 'elysia'
import { getProducts } from '@server/services/produtos'

const Product = t.Object({ id: t.String(), name: t.String(), price: t.Number() })

export const produtosRoutes = new Elysia({ prefix: '/produtos', tags: ['Produtos'] }).get(
  '/',
  async () => ({ success: true as const, products: await getProducts() }),
  {
    response: { 200: t.Object({ success: t.Literal(true), products: t.Array(Product) }) },
    detail: { summary: 'Listar produtos', description: 'Todos os produtos do catálogo.' },
  },
)
```

Registre com `.use(produtosRoutes)` em `app/server/routes/index.ts`. No navegador,
`const { data, error } = await api.produtos.get()` já sabe o formato da resposta. O `response` e o `detail` são obrigatórios: é
deles que saem os tipos e o `/swagger`.

## Tarefas

O Next não tem fila. Aqui:

```ts
// FluxStack: app/server/jobs/relatorio.ts
import { defineJob } from '@server/background'
import { getProducts } from '@server/services/produtos'

export const relatorio = defineJob({
  name: 'relatorio',
  every: '0 3 * * *', // todo dia às 3h
  run: async () => {
    console.log(`Produtos no catálogo: ${(await getProducts()).length}`)
  },
})
```

Exporte-a em `app/server/jobs/index.ts` (`export { relatorio } from './relatorio'`). Fora do horário: `await relatorio.enqueue()`.
Com `--db sqlite` a fila sobrevive a uma queda.

## Tempo real

O Next não tem. Aqui o estado mora numa classe no servidor, e a tela acompanha:

```ts
// FluxStack: app/server/live/LiveEstoque.ts
import { LiveComponent } from '@core/types/types'

export class LiveEstoque extends LiveComponent<typeof LiveEstoque.defaultState> {
  static componentName = 'LiveEstoque'
  static singleton = true // um estado só, visto por todos
  static publicActions = ['vender'] as const
  static updatableFields = [] as const // o navegador só muda o estado pelas actions
  static defaultState = { unidades: 10 }

  vender() {
    if (this.state.unidades > 0) this.state.unidades--
  }
}
```

```tsx
// FluxStack: app/client/src/live/Estoque.tsx
'use client'
import { Live } from '@/core/client'
import { LiveEstoque } from '@server/live/LiveEstoque'

export function Estoque() {
  const estoque = Live.use(LiveEstoque)
  return (
    <button onClick={() => estoque.vender()} disabled={!estoque.$ready}>
      Restam {estoque.$state.unidades}
    </button>
  )
}
```

Na página, envolva com `<LivePage>` (de `framework/LivePage`), que abre a conexão.

## Migrar um projeto pequeno, passo a passo

1. `bunx create-fluxstack loja --db sqlite` e `bun run dev`. Abra `/` e `/swagger`. Com `--empty`, o projeto vem sem os exemplos.
2. **Dados.** Leve `lib/` para `app/server/services/`. Troque cada `'use cache'` + `cacheTag` por `cached(fn, { key, tags })`.
3. **Páginas.** Copie `app/**/page.tsx` para `app/client/src/pages/`, com o nome novo (tabela acima). Em cada uma: tire o
   `await` de `params`; troque `next/link` por `RscLink` e `next/navigation` por `framework/control-flow` (`notFound`,
   `redirect`) e `framework/navigation` (`navigate`, `refresh`); `generateMetadata` vira `metadata`, e `generateStaticParams`
   vira `staticParams`.
4. **Páginas por pessoa.** Em toda página que usa `cookies()`, `headers()`, `searchParams` ou a sessão: ponha
   `export const cache = false` e troque por `pageRequest()` e `currentUser()`.
5. **Layouts e telas especiais.** Renomeie com `_` na frente. O layout raiz é `pages/_layout.tsx`, que já existe: leve para
   ele o cabeçalho e o rodapé, sem `<html>` nem `<body>`. Os atributos dos dois vão em `export const document`.
6. **Actions.** Copie os arquivos `'use server'`. Troque a validação por `parseInput`, a sessão por `currentUser()` e
   `updateTag` por `await revalidateTag`.
7. **API.** Cada `route.ts` vira uma rota do Elysia com `response` e `detail`. No navegador, troque o `fetch` por `api`.
8. **Middleware.** Redirecionamentos vão para um plugin com `onBeforeRoute`. Proteção de página vai para a página.
9. **Ambiente.** Cada `process.env.X` vira um campo em `config/`. O servidor não liga se faltar um obrigatório.
10. **Login.** Use o que já vem (`currentUser()`, as rotas `/api/auth`), ou ligue o seu provedor em `initAuth({ provider })`.
11. **Bibliotecas.** As que importam `next/*` não rodam aqui: troque pelo adaptador que não é do Next, ou por outra.
12. `bunx tsc --noEmit` e `bun run build`. O build monta as páginas de endereço fixo e falha, dizendo qual, se uma não montar.
13. **Publicar.** Um contêiner, com o `Dockerfile` da raiz, e um volume para `/app/data` e outro para `/app/uploads`:
    [Publicar o site](../resources/deploy.md). Não cabe em hospedagem sem servidor.
