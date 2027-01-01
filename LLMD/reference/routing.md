# Routing — file-based (RSC)

**Version:** 1.26.0 | **Updated:** 2026-12-27

Como funciona por dentro: [`../../specs/02-frontend-rsc.md`](../../specs/02-frontend-rsc.md).

## Como funciona

FluxStack usa **roteamento file-based** dirigido por **React Server Components**
(`@vitejs/plugin-rsc`). RSC é o modo padrão; só `RSC_ENABLED=false` o desliga.

- Descoberta: `@core/client/framework/routes.ts` lê `pages/**/*.tsx` via `import.meta.glob`. Os arquivos de
  `app/client/src/framework/` (`RscLink`, `address`, `navigation`...) só apontam para os do framework: importe deles, e não os edite.
- Convenção de nomes:
  - `index.tsx` → `/`
  - `about.tsx` → `/about`
  - `[slug].tsx` → `/:slug`
  - `[...rest].tsx` → `/*`
- `params` vem decodificado (`promoção`, não `promo%C3%A7%C3%A3o`); não use `decodeURIComponent` nele. Nome de arquivo com acento funciona.
- `/tags/next.js` abre `tags/[nome].tsx`, se não houver um arquivo com esse nome. Direto na raiz (`[nome].tsx`), não.
- A rota mais específica vence (fixa, depois `[param]`, depois `[...resto]`); o server component recebe `{ params }`.
- `(loja)/carrinho.tsx` → `/carrinho`: pasta entre parênteses é um [grupo](#grupos-de-páginas).
- Duas páginas no mesmo endereço são erro, no dev e no build, com o nome dos dois arquivos.
- Só `.tsx` vira página. Textos em Markdown: [`../resources/mdx.md`](../resources/mdx.md).
- Arquivos em PascalCase e qualquer arquivo ou pasta com `_` na frente não viram rota.
- O menu do cabeçalho (`components/SiteHeader.tsx`, que é do projeto) sai das rotas descobertas.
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

type Params = RouteParams<'posts/[slug]'> // caminho do arquivo em pages/: { slug: string }

export const title = async ({ slug }: Params) => (await findPost(slug))?.title ?? 'Post'
export const description = 'Texto fixo ou função dos params'

export default async function Post({ params }: PageProps<'posts/[slug]'>) {
  const post = await findPost(params.slug)
  if (!post) notFound() // 404 com o `_not-found.tsx` mais próximo
  if (post.movedTo) redirect(post.movedTo) // 307; permanente: redirect(url, 308)
  return <article>{post.body}</article>
}
```

Num arquivo `'use client'`, `title`, `metadata`, `cache`, `staticParams` e os outros exports não valem (há um aviso no dev e no
build): deixe a página no servidor e ponha a parte interativa em outro arquivo.

`title` em texto fixo também é o nome no menu (`export const nav = 'Outro'` muda, `nav = false` esconde).
A página é igual para todos e fica em cache. Para usar login, cookies ou a busca (`?q=`) no render, declare
`export const cache = false`: ver [Página por pessoa](../resources/page-cache.md#página-por-pessoa).

Não chame `notFound()`/`redirect()` dentro de um `try` que engula o erro.

## Título, prévia em redes sociais e buscadores

```tsx
import type { Metadata } from '../framework/routes'

export const metadata: Metadata = {
  title: 'Quem somos',
  description: 'A história da empresa',
  canonical: '/sobre',
  openGraph: { image: '/capa.jpg', type: 'article' }, // título, descrição e endereço vêm de cima
  robots: 'noindex', // só se a página não deve aparecer em buscadores
  lang: 'en', // só se for diferente do resto do site (APP_LANG, padrão pt-BR). Site em vários idiomas: ../resources/i18n.md
}
```

- O que é de todas as páginas vai uma vez só, no [`_layout.tsx`](#para-o-site-inteiro-ou-uma-parte-dele).
- Página dinâmica: uma função, `export const metadata = async ({ slug }: Params): Promise<Metadata> => ({ ... })`.
- `title` e `description` soltos continuam valendo; o que estiver em `metadata` vence.
- Defina `APP_URL=https://site.com`: ele completa `canonical` e `og:image`, que só valem com o endereço inteiro. Defina-o
  no build e no servidor: as páginas geradas saem com o do build e são remontadas com o do servidor logo depois de ligar.
- Anote o tipo `Metadata`: sem ele, um campo com nome errado passa. Um export com nome quase certo (`titel`,
  `metdata`) gera um aviso no terminal do dev e no `bun run build`.

### Para o site inteiro, ou uma parte dele

`metadata`, `title` e `description` num `_layout.tsx` valem para as páginas da pasta e das de dentro:

```tsx
// pages/_layout.tsx
export const metadata: Metadata = {
  title: { template: '%s | Minha loja', default: 'Minha loja' },
  openGraph: { siteName: 'Minha loja', image: '/capa.jpg' },
  icons: { icon: '/loja.png', apple: '/loja-180.png' }, // em app/client/public; sem `icon`, vale /favicon.svg
  manifest: '/manifest.webmanifest',
  themeColor: '#111111',
}

// pages/busca.tsx
export const title = 'Busca' // na aba: "Busca | Minha loja", com a capa e o nome do site na prévia
```

- Da raiz para a página, vale o mais próximo. `openGraph` e `twitter` juntam campo a campo; o resto é trocado inteiro.
- O `template` vale para os títulos de dentro, não para o `default` ao lado dele. Página que já escreve `Busca | Minha loja`
  ficaria com o nome duas vezes: tire-o dela ao pôr o modelo.
- `canonical` e `openGraph.url` são de uma página só e não passam adiante.
- As telas de 404 e de erro têm título próprio e ficam só com ícones, manifest e cor.
- Pode ser função, como na página: recebe os `params` dela.

### sitemap.xml e robots.txt

Os dois já existem. O sitemap traz as páginas do menu e as de `staticParams`, lidas a cada pedido; ficam de fora
`nav = false` e `robots: 'noindex'`. Para outros endereços, em `app/server/index.ts`:

```ts
import { addSitemapPaths } from '@core/plugins/built-in/rsc'

addSitemapPaths(async () => (await listProducts()).map(({ id }) => `/produto/${id}`))
```

Um arquivo em `app/client/public/` ou uma rota sua no mesmo endereço tem preferência. `RSC_SITEMAP=false` desliga.

## Imagens

```tsx
import { Image } from '../framework/Image'
import capa from './capa.jpg?image'

<Image src={capa} alt="Fachada da loja" priority />
<Image src={capa} alt="" width={400} />
<Image src="/api/uploads/x.png" alt="Foto do perfil" width={200} height={200} />
```

- `bun add -d sharp` uma vez no projeto: o build gera WebP de 640, 1080 e 1920 px (nunca maior que a original), e o
  navegador baixa só o que cabe na tela. Sem ele, vai a original, com um aviso no build. O `sharp` fica fora da
  imagem Docker final. No Alpine ele precisa da versão 3.20 ou mais nova.
- As medidas vêm do arquivo: o texto não pula quando a imagem chega. Foto de celular tirada em pé pode trazer o giro só
  anotado; quem o lê é o `sharp`, e sem ele as medidas saem trocadas.
- `priority` só na maior imagem do começo da página. As outras carregam ao se aproximar da tela.
- Se a imagem não ocupa a largura toda, diga quanto: `sizes="(max-width: 700px) 100vw, 50vw"`.
- Vale para PNG, JPEG, WebP e GIF (este sem conversão) guardados junto do código. SVG: `import logo from './logo.svg'`
  e `<img>`. Imagem enviada por alguém vai como está, e o tipo pede `width` e `height`.
- Em dev nada é convertido. As conversões ficam em `node_modules/.cache/fluxstack/images`.

## CSS

- `app/client/src/index.css` vale no site todo.
- CSS importado num `_layout.tsx` vai com as páginas daquela pasta; numa página, só com ela; num componente, com quem o usa.
- Depois de navegar, o CSS da página anterior continua carregado na aba: use nomes próprios ou CSS Modules, e não uma regra que mude o
  `body` numa página só.

## Fontes

O modelo usa a fonte do sistema, que não pesa nada. Para outra, sirva-a pelo próprio site:

```bash
bun add @fontsource-variable/inter
```

```css
/* app/client/src/index.css, logo depois de @import "tailwindcss" */
@font-face {
  font-family: "Inter Variable";
  src: url("@fontsource-variable/inter/files/inter-latin-wght-normal.woff2") format("woff2");
  font-weight: 100 900;
  font-display: optional;
}

body {
  font-family: "Inter Variable", ui-sans-serif, sans-serif; /* na regra `body` que já existe */
}
```

```tsx
// app/client/src/pages/_layout.tsx: o navegador pede a fonte junto com o CSS, e não depois dele
import interLatin from '@fontsource-variable/inter/files/inter-latin-wght-normal.woff2'

// primeira linha dentro do <> do RootLayout
<link rel="preload" as="font" type="font/woff2" href={interLatin} crossOrigin="" />
```

- O texto não pula: com `optional`, a fonte que não chega logo no começo fica para a próxima visita, que já a tem guardada, e esta
  segue com a do sistema. Para ela aparecer sempre, `swap` no lugar de `optional`: o texto pula quando ela chega.
- O arquivo `latin` cobre o português. Outros alfabetos estão em `latin-ext`, `cyrillic`... na mesma pasta, cada um com o seu
  `@font-face` e o `unicode-range` que está no `index.css` do pacote. Pré-carregue só o que toda página usa.
- `crossOrigin=""` é obrigatório: sem ele, o navegador baixa a fonte duas vezes.
- O pacote já traz a licença.

## Scripts de terceiros

| Escrito na página                   | Primeira visita | Chegando por um link |
| ----------------------------------- | --------------- | -------------------- |
| `<script async src="...">`          | roda            | roda, uma vez só     |
| `<script src>` ou com código dentro | roda            | **não roda**         |
| `<Script>`, de `framework/Script`   | roda            | roda, uma vez só     |

Para carregar e pronto, `<script async src="...">` basta. Para código colado, ou para saber quando carregou:

```tsx
import { Script } from '../framework/Script'

<Script id="medidor">{`window.dataLayer = window.dataLayer || []`}</Script>
<Script src="https://exemplo.com/chat.js" strategy="lazy" data-conta="42" />
<Script src="https://exemplo.com/mapa.js" onReady={() => window.Mapa.init()} /> {/* num arquivo 'use client' */}
```

- Carrega uma vez por `src` (ou `id`), na página onde aparecer primeiro. Na raiz (`_layout.tsx`), vale para o site.
- `strategy="lazy"`: só quando o navegador estiver parado. O padrão é logo que a página fica interativa.
- `onReady`: cada vez que a tela aparece, com o script já carregado. `onLoad`: só quando ele carrega. `onError`: não carregou; a
  próxima tela que o usar tenta de novo.
- Os outros atributos vão para a tag (`crossOrigin`, `integrity`, `data-*`).
- O código roda como está: nunca monte esse texto com algo que veio de quem visita.

Contar página vista a cada navegação, no `_layout.tsx` da raiz:

```tsx
'use client'
export function PageViews() {
  const pathname = usePathname()
  useEffect(() => window.medidor.pageView(pathname), [pathname])
  return <Script id="medidor">{`window.medidor = window.medidor || criarMedidor()`}</Script>
}
```

O `Script` de dentro roda antes do efeito de quem o usa. Com `src`, conte a primeira no `onReady`.

O que precisa rodar antes de a tela aparecer (tema escuro) é um `<script>` comum no `_layout.tsx` da raiz, que só precisa rodar na
primeira visita:

```tsx
export const document: PageDocument = { html: { suppressHydrationWarning: true } }

<script>{`if (localStorage.tema === 'escuro') document.documentElement.classList.add('dark')`}</script>
```

## Telas especiais

Valem para a pasta onde estão e para as de dentro. Exemplo real em `pages/blog/_not-found.tsx`.

| Arquivo          | Recebe                 | Quando aparece                                                                                |
| ---------------- | ---------------------- | --------------------------------------------------------------------------------------------- |
| `_layout.tsx`    | `{ children, params }` | Moldura. Aninham da raiz até a página e continuam montados na navegação                       |
| `_loading.tsx`   | nada                   | Enquanto a página `async` não fica pronta                                                     |
| `_error.tsx`     | `{ error, reset }`     | Erro no servidor ou no navegador. Precisa de `'use client'`. `reset()` busca a página de novo |
| `_not-found.tsx` | `{ params }`           | `notFound()` ou endereço inexistente abaixo da pasta                                          |

```tsx
// pages/_error.tsx
'use client'
import type { ErrorPageProps } from '../framework/routes'

export default function ErrorPage({ error, reset }: ErrorPageProps) {
  return (
    <p>
      {error.message} (código {error.digest}) <button onClick={reset}>Tentar de novo</button>
    </p>
  )
}
```

### A moldura da raiz

`pages/_layout.tsx` é onde ficam o cabeçalho, o rodapé, os provedores e os atributos do documento. Nada disso pede mexer em `framework/`:

```tsx
import type { LayoutProps, PageDocument } from '../framework/routes'

// Opcional. O `lang` não entra aqui: vem da página.
export const document: PageDocument = { html: { className: 'dark' }, body: { className: 'bg-black' } }

export default function RootLayout({ children }: LayoutProps) {
  return (
    <>
      <SiteHeader />
      <main id="conteudo" tabIndex={-1}>
        {children}
      </main>
    </>
  )
}
```

- Um `<main>` por página, aqui; as páginas não têm o seu. 404 e erro também saem dentro da moldura.
- O link "Pular para o conteúdo" do modelo é para quem navega com o teclado: mantenha-o como o primeiro da página.
- `document` só vale neste arquivo, sem `'use client'`. Tema escolhido por quem visita muda o `<html>` no navegador: ponha
  `suppressHydrationWarning: true` em `html`.

### Regras

- Erro no próprio `_layout.tsx` é tratado pelo `_error.tsx` da pasta de cima.
- Em produção `error.message` é genérica. O erro completo vai para o log do servidor com o mesmo `digest`.
- **Status HTTP:** 404, 500 e 307 saem corretos quando acontecem antes do envio. Com `_loading.tsx` (ou dentro
  de um `<Suspense>`), o envio começa antes: o status fica 200 e o navegador mostra a tela ou segue o redirect.

## Grupos de páginas

Uma pasta entre parênteses organiza as páginas e tem telas próprias, sem aparecer no endereço:

```
pages/
  _layout.tsx             todas as páginas
  _not-found.tsx
  (site)/_layout.tsx      moldura do site
  (site)/index.tsx        /
  (site)/sobre.tsx        /sobre
  (loja)/_layout.tsx      moldura da loja
  (loja)/produto/[id].tsx /produto/7 — PageProps<'(loja)/produto/[id]'> ou PageProps<'produto/[id]'>
```

- Links, `revalidatePath`, `staticParams` e o sitemap usam o endereço, sem o grupo.
- Um endereço que não existe mostra o `_not-found.tsx` da raiz: não há como saber de que grupo ele seria. O do grupo vale
  para o `notFound()` chamado nas páginas dele.
- O cabeçalho está em `pages/_layout.tsx` e aparece em todos os grupos. Para um por grupo, tire-o de lá e ponha no `_layout.tsx` de cada um.

## Envio aos poucos

O que está pronto sai na hora; a parte lenta chega depois, na mesma resposta. Basta separá-la num
`<Suspense>` (ou usar `_loading.tsx` para a página inteira):

```tsx
<h1>Painel</h1>
<Suspense fallback={<p>Carregando vendas…</p>}><Vendas /></Suspense>
```

Vale também na primeira visita de uma página cacheável, que é enviada e guardada ao mesmo tempo. Página cujo
render teve erro não é guardada.

A parte que chega depois vem escondida no fim do HTML, e só o JavaScript a mostra. Isso vale para quem recebeu aos
poucos: a página do build e a do cache são montadas por inteiro e se leem sem JavaScript. Página que nunca vai para o
cache (`cache = false`, pessoa logada) só fica legível sem JavaScript se a parte lenta estiver fora de `<Suspense>`. Com proxy na frente, desligue o buffer dele (o nginx já é avisado por header).

## Navegação

`RscLink` busca `<caminho>.rsc` e troca só o conteúdo. Cuida de query, hash, voltar/avançar e rolagem.
Uma navegação nova cancela a anterior. Se a busca falhar, ou se o servidor já for de outro build, a página abre pelo carregamento normal.

`RscLink` busca a página antes do clique: mouse parado no link, foco ou toque. A cópia vale 30 s e uma navegação,
com até 20 guardadas. Não busca links externos, endereços que não são páginas nem com economia de dados ligada.
Use `prefetch={false}` quando só abrir a página já tem efeito (ex.: `/sair`) ou é caro.

Em produção, o link que fica na tela também adianta a página, **se o servidor já a tiver pronta** (do build ou do
cache). Página pessoal, com query ou sem cópia guardada responde vazio, sem ser montada; para quem entrou nem se
pergunta. São no máximo dez páginas por tela, duas por vez, depois que a página atual carregou, e cada cópia vale dois
minutos. Uma Server Action ou uma gravação pelo cliente `api` descarta as cópias; depois de gravar com `fetch` direto,
chame `refresh()`. O JavaScript da outra página só vem com o mouse no link ou o clique. Para uma página estar sempre pronta, dê a
ela `cache = { tags: [...] }`: sem isso a cópia vence em 60 s e só volta com uma visita.

Em código client: `navigate('/x')`, `navigate('/x', { replace: true, scroll: false })` e `refresh()`, de `framework/navigation`.

### Links conferidos pelo TypeScript

Link para página que não existe é erro de tipo: no editor, no terminal do `dev` e no `build`. Vale em `RscLink`, `navigate()`,
`prefetch()`, `redirect()` e no `href()` dos sites com idiomas.

```tsx
<RscLink href="/sobr" />               // erro: não há página nesse endereço
<RscLink href={`/blog/${slug}`} />     // certo
<RscLink href={`/blgo/${slug}`} />     // erro
<RscLink href={vindoDoBanco as Href} /> // só se conhece ao rodar: import type { Href } from '@core/utils/href'
```

- Endereço de fora, `#ancora`, `?busca`, `mailto:`, `tel:`, `/api/...`, `/swagger` e arquivos (`/tabela.pdf`) são aceitos. Outra rota
  sua fora de `/api` pede `as Href`.
- Um `[param]` aceita qualquer texto: `/blog/` seguido de um slug que não existe passa. Com `[slug].tsx` na raiz de `pages/`, todo
  endereço passa.
- Num site com idiomas, escreva o endereço sem o idioma: `href('/sobre')`, ou `href('/sobre', 'en')`. `"/en/sobre"` à mão é erro.
- Os endereços ficam em `.fluxstack/routes.d.ts`, que o `dev` refaz a cada página criada ou apagada, e o `build`, antes de conferir os
  tipos. A pasta não vai para o Git. Num clone novo, um `bunx tsc` sozinho ainda não confere os links: no CI, use `bun run build`.
- Ligado nos projetos novos, por `"fluxstack": { "typedLinks": true }` no `package.json`. Num projeto atualizado de antes da 1.26,
  escreva essa linha, para valer também no CI e na imagem, ou ponha `TYPED_LINKS=true` no `.env`. A variável, quando existe, tem
  preferência: `TYPED_LINKS=false` desliga. Só com páginas no servidor.

`RscLink` aceita os atributos de `<a>`, e mais:

- `replace`: "voltar" não passa pela página de agora. Bom para abas e filtros.
- `scroll={false}`: a página nova aparece na altura em que a pessoa está, em vez de no topo.
- `onClick`: roda antes de navegar; `event.preventDefault()` impede. Como todo evento, só num arquivo `'use client'`.

### Onde a pessoa está e para onde vai

```tsx
'use client'
import { useLinkStatus, useNavigating, useParams, usePathname, useSearchParams } from '../framework/address'
```

| Função              | Devolve                                                                                              |
| ------------------- | ---------------------------------------------------------------------------------------------------- |
| `usePathname()`     | O caminho, como na barra de endereços (`/en/sobre`). Já sai certo no HTML                            |
| `useParams()`       | Os `params` da página                                                                                |
| `useSearchParams()` | A busca (`.get('q')`). Vazia no HTML, que é igual para todos; a do endereço logo depois              |
| `useNavigating()`   | O endereço que está abrindo, ou `null`                                                               |
| `useLinkStatus()`   | `{ pending }`, dentro de um `RscLink`: a página dele está abrindo? Só o link clicado responde `true` |

Para marcar o item atual de um menu, nem é preciso: o `RscLink` da página que está na tela já sai com `aria-current="page"`,
também num `_layout.tsx`, que continua montado ao navegar. Com o Tailwind: `className="aria-[current=page]:font-bold"`. Para outra
regra (a seção inteira, por exemplo), use `usePathname()` e passe o seu `aria-current`.

```tsx
// pages/_navigation.tsx
'use client'
import { useLinkStatus, useNavigating } from '../framework/address'

/** `<RscLink href="/relatorio">Relatório <Spinner /></RscLink>` */
export function Spinner() {
  return useLinkStatus().pending ? <span className="animate-pulse">…</span> : null
}

/** Barra de progresso, no `_layout.tsx` da raiz. */
export function Progress() {
  return useNavigating() ? <div role="progressbar" aria-label="Abrindo a página" className="barra" /> : null
}
```

Busca que vai para o endereço, sem recarregar:

```tsx
const search = useSearchParams()
<form
  onSubmit={(event) => {
    event.preventDefault()
    const q = String(new FormData(event.currentTarget).get('q'))
    navigate(`/busca?${new URLSearchParams({ q })}`)
  }}
>
  <input key={search.get('q')} name="q" defaultValue={search.get('q') ?? ''} />
</form>
```

- `history.pushState` chamado à mão não muda o que estas funções devolvem: use `navigate()`.
- Não valem no modo SPA (`RSC_ENABLED=false`): lá, use as de mesmo papel do React Router.

## Formulários

Use Server Actions: [`../resources/server-actions.md`](../resources/server-actions.md).

## Páginas com Live Components

Envolva com `LivePage` (conexão Live + isolamento de erro). O HTML já
sai com o estado inicial; no navegador o componente conecta e assume o estado do servidor.

```tsx
// app/client/src/pages/placar.tsx (server component)
import { LivePage } from '../framework/LivePage'
import { Placar } from '../live/Placar'

export default function PlacarPage() {
  return (
    <LivePage title="Placar">
      <Placar inicial={10} />
    </LivePage>
  )
}
```

```tsx
// app/client/src/live/Placar.tsx
'use client'
import { Live } from '@/core/client'
import { LivePlacar } from '@server/live/LivePlacar'

export function Placar({ inicial }: { inicial: number }) {
  const placar = Live.use(LivePlacar, { initialState: { pontos: inicial } })
  return (
    <button disabled={!placar.$ready} onClick={() => placar.somar()}>
      {placar.$state.pontos}
    </button>
  )
}
```

- **O HTML fica em cache e é igual para todos.** `defaultState` e `initialState` são
  públicos: nada de usuário, token ou dado protegido (carregue no `onMount()` do componente).
- **Dado do servidor no HTML:** a página passa props (acima) e o demo usa em `initialState`.
  O valor volta do navegador no mount, e o servidor só o aceita se a classe listar o campo:
  `static mountFields = ['pontos'] as const`. Sem isso ele é ignorado, com um aviso no terminal do dev, e
  o componente começa do `defaultState`. Aceito, continua sendo um valor que veio de fora: não confie nele.
- **Antes de montar** as actions rejeitam (`NOT_CONNECTED`/`NOT_MOUNTED`): desabilite os
  botões com `!placar.$ready`. Campos `$field` já aceitam texto e o enviam ao montar.
- **Valor só do navegador** (sorteio, `localStorage`, relógio) não pode sair no primeiro
  render: use `useSyncExternalStore` com valor vazio no servidor. Exemplo pronto:
  `hooks/useTabName.ts`.
- **Server component lento ao lado do Live:** ponha-o no seu próprio `<Suspense>`; sem isso, a página Live
  inteira espera por ele. Erro, `notFound()` e `redirect()` dele vão para as telas da rota.
- **Componente que não suporta SSR** (`window` no render): `<LivePage ssr={false}>`, ou
  `<ClientOnly fallback={...}>` só em volta dele. Se um demo quebrar no servidor sem isso,
  ele vira placeholder, o erro vai para o log e o navegador tenta de novo.
- Se o componente client estiver dentro de um server component seu (e não escrito direto em
  `<LivePage>`), a primeira visita após ligar o servidor pode mandar o placeholder antes do
  conteúdo; com JavaScript a tela se completa sozinha.

A conexão abre na primeira página com `<LivePage>` e continua a mesma dali em diante, também ao passar por páginas sem
Live. Quem só visita páginas sem Live não baixa o cliente (cerca de 10 KB) nem conecta. Para usar `Live.use()` fora de um
`<LivePage>`, envolva com `<LiveConnection>`, de `framework/LiveConnection.tsx`.

## Modo SPA (sem RSC)

Com `RSC_ENABLED=false` o app vira uma SPA com React Router: as rotas ficam em `app/client/src/App.tsx` e a
entrada é `main.tsx`. `pages/` deixa de gerar rotas, e não há HTML do servidor, cache de página nem Server
Actions. `bun run cli create <nome> --mode spa` cria um projeto já assim. Com o RSC ligado, esses dois arquivos
não são usados.

### De SPA para páginas no servidor

O `upgrade` não troca o modo: um projeto SPA continua SPA. A troca é à mão, uma tela por vez, e as telas continuam rodando no
navegador como antes; o que muda é quem decide a rota.

1. **Ligue o modo.** `RSC_ENABLED=true` no `.env` e, no `Dockerfile` da raiz, `ARG RSC_ENABLED=true`. As rotas de `App.tsx`
   deixam de valer, e a página inicial passa a ser `pages/index.tsx`.
2. **Rode `bun run dev`.** Ele lista cada rota de `App.tsx` que ainda não tem página, com o arquivo a criar (o `build` também):

   ```
   App.tsx tem 2 rotas sem página. Com páginas no servidor, respondem 404:
     /clientes       crie app/client/src/pages/clientes.tsx
     /clientes/:id   crie app/client/src/pages/clientes/[id].tsx
   ```

3. **Crie cada arquivo**, apontando para a tela que já existe:

   ```tsx
   // app/client/src/pages/clientes/[id].tsx
   'use client'
   export { ClientePage as default } from '../../screens/Clientes'
   ```

4. **Na tela, troque o que vinha do `react-router`:** aqui não há `<Router>`, e a tela que ainda o usa responde 500.

   | React Router                         | Aqui                                                                     |
   | ------------------------------------ | ------------------------------------------------------------------------ |
   | `<Link to="/x">`                     | `<RscLink href="/x">`, de `framework/RscLink`                            |
   | `useNavigate()` e `navigate('/x')`   | `navigate('/x')`, de `framework/navigation` (uma função, não um hook)    |
   | `useParams()`                        | `useParams()`, de `framework/address`                                    |
   | `const [search] = useSearchParams()` | `const search = useSearchParams()`, de `framework/address`; para mudar a busca, `navigate()` |
   | `useLocation().pathname`             | `usePathname()`, de `framework/address`                                  |
   | `<Route element={<Layout />}>`       | `pages/_layout.tsx`, na pasta das páginas que ele envolve                |
   | `<Route path="*">`                   | `pages/_not-found.tsx`                                                   |

   Ponha `'use client'` na primeira linha da tela: ela usa hooks.
5. **Tela com Live Component:** envolva com `<LivePage>` numa página do servidor, como em [Páginas com Live Components](#páginas-com-live-components).
6. Quando o aviso sumir, `App.tsx`, `main.tsx` e o `react-router` não são mais usados.

A tela migrada assim já sai no HTML do servidor, mas ainda busca os dados no navegador. O ganho seguinte é tirar o
`'use client'` da página, buscar os dados nela (`async`) e deixar no arquivo client só o que tem evento ou estado.
