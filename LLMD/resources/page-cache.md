# Cache: páginas, dados e trechos

Tudo mora no servidor, usa o mesmo driver (`setRscCacheDriver`) e sai pelas mesmas tags.

## Página

```tsx
export const cache = { tags: ['posts'] } // sem prazo: sai com revalidateTag('posts')
export const cache = { revalidate: 120 } // prazo em segundos
export const cache = false // montada para cada pessoa, nunca guardada
```

Sem nada disso, vale `RSC_CACHE_TTL` (60 s). O cache de página só liga em produção.

### Quem recebe a cópia

| A página                                       | Anônimo | Com login, `Authorization` ou query                        |
| ---------------------------------------------- | ------- | ---------------------------------------------------------- |
| declara `cache = { tags }` ou `{ revalidate }` | cópia   | cópia                                                      |
| não declara `cache`                            | cópia   | render novo a cada pedido, com o mesmo conteúdo do anônimo |
| `cache = false`                                | render  | render, enxergando quem pediu                              |

Declarar `cache` é dizer como a página se renova, e por isso a cópia passa a servir a todos:

- Quem grava um dado precisa avisar: `await revalidateTag('posts')`. Sem isso, quem gravou também vê a cópia antiga.
- A query é ignorada no servidor: `/blog?utm_source=x` recebe a cópia de `/blog`. A tela ainda a lê no navegador.
- O render não enxerga quem pediu, com ou sem `cache` declarado: `currentUser()` e `pageRequest()` lançam, e o que
  vai para o cache é montado sem cookie, sem `Authorization` e sem a query. O que é da pessoa vem depois, pelo
  navegador (`useSessionUser()`), ou a página é `cache = false`.
- Um pedido com `Cache-Control: no-store` continua fora do cache.

O que o navegador e o CDN recebem:

| Resposta                                                             | `Cache-Control`                            |
| -------------------------------------------------------------------- | ------------------------------------------ |
| cópia guardada, para quem já tem o cookie CSRF                       | `public, s-maxage, stale-while-revalidate` |
| cópia guardada, primeira visita de um anônimo (leva o cookie CSRF)   | `private, no-cache`                        |
| com sessão ou `Authorization`, `cache = false`, Server Action, 404   | `private, no-store`                        |
| página ainda em envio (sem cópia guardada e render de mais de 10 ms) | `private, no-store`                        |
| HTML de página com [parte pessoal](#parte-pessoal-personal)          | `private, no-store`                        |

Com `no-cache` a primeira página que a pessoa abre volta na hora no "voltar" do navegador; com `no-store` o Chrome a
recarregaria. Ela é igual para todos: o que é de quem está logado continua `no-store`.

Uma página nunca sai com `Cache-Control: public` e `Set-Cookie` ao mesmo tempo: se algum código puser um cookie
na resposta, ela vira `private, no-store`, para um CDN não guardar o cookie de alguém.

### Quando o prazo vence

Ninguém espera o render. Por `RSC_CACHE_SWR` segundos (60) depois do prazo, quem entra recebe a cópia na hora, e
a página é remontada por trás, uma vez só:

```tsx
export const cache = { revalidate: 60 }
// de 0 a 60 s: cópia. De 60 a 120 s: cópia na hora, e uma remontagem por trás. Depois de 120 s: alguém espera.
```

- Uma página pouco visitada mostra, uma vez, o conteúdo de até `prazo + RSC_CACHE_SWR` atrás. Precisa do prazo
  exato? `RSC_CACHE_SWR=0`.
- Se a remontagem falhar, a cópia continua saindo até o fim do prazo extra, e o erro vai para o log.
- `revalidateTag` e `revalidatePath` não esperam nada disso: descartam na hora.
- O dado de `cached()` não ganha prazo extra: a remontagem o calcula de novo.
- A cópia vencida sai com `s-maxage=1, stale-while-revalidate=0`: um CDN na frente não soma o prazo dele.
- Se a página usa dado com prazo (`cached()` com `revalidate`), a sobra não passa do menor desses prazos: preço que vale 5 segundos
  aparece no máximo 10 segundos atrás, e não 65.

## Página por pessoa

Com `export const cache = false` o render enxerga quem pediu: login, cookies e a busca do endereço.

```tsx
// app/client/src/pages/pedidos.tsx
import { currentUser, pageRequest } from '@server/page'
import { redirect } from '../framework/control-flow'

export const cache = false

export default async function Orders() {
  const user = await currentUser()
  if (!user) redirect('/entrar')
  const { searchParams, cookies } = pageRequest() // também: url, headers, ip
  const orders = await ordersOf(user.getAuthId(), searchParams.get('mes'))
  return <h1>Pedidos de {user.toJSON().name}: {orders.length}</h1>
}
```

- Por papel: `if (!user?.getRoles?.().includes('admin')) notFound()`.
- `_layout`, `title`, `_error` e os trechos em `<Suspense>` dessa página também enxergam. Num `_layout` dividido com páginas em
  cache, `currentUser()` falha nelas: ponha-o numa pasta só de páginas por pessoa.
- Ela nunca é guardada: nem na memória, nem no build, nem no navegador ou na CDN (`private, no-store`).
- Quando alguém entra ou sai, em qualquer aba, a página é buscada de novo e as cópias de links pré-carregados são descartadas.
- O render só lê. Para gravar um cookie, use uma Server Action.
- **Sem `cache = false`, `currentUser()` e `pageRequest()` lançam**, para todos: a página iria para o cache com o nome de alguém.
  `cached()` também não enxerga quem pediu: passe o id como argumento.
- Só uma parte da página é da pessoa, e o resto é igual para todos? Deixe a página em cache e use uma parte pessoal,
  logo abaixo: ela abre mais rápido.

## Parte pessoal: `personal`

A página é igual para todos e fica guardada; um pedaço dela é de quem pediu. A página guardada sai na hora, e o
servidor monta só esse pedaço, enxergando a pessoa, e o manda no fim da mesma resposta.

```tsx
// app/client/src/pages/produto/[id].tsx
import { currentUser } from '@server/page'
import { personal } from '../../framework/personal'
import type { PageProps } from '../../framework/routes'

const Cart = personal('cart', async ({ currency }: { currency: string }) => {
  const user = await currentUser() // só aqui dentro; `pageRequest()` também
  if (!user) return <a href="/entrar">Entrar</a>
  return <a href="/carrinho">{await countItems(user.getAuthId(), currency)} itens</a>
})

export const cache = { tags: ['produtos'] }

export default async function Product({ params }: PageProps) {
  const product = await getProduct(params.id) // igual para todos: vai para o cache
  return (
    <>
      <h1>{product.name}</h1>
      <Cart currency="BRL" fallback={<a href="/carrinho">Carrinho</a>} />
    </>
  )
}
```

- **`fallback`** é o que aparece até a parte chegar, e o que fica sem JavaScript, para um robô e quando a parte falha.
  Faça dele algo que sirva sozinho: um link para o carrinho, "Entrar". Ele é montado com a página, sem ver ninguém.
- **O nome** (`'cart'`) é único no app: é ele que a cópia guardada leva. Repetido, o build para.
- **As props** ficam guardadas com a página, no servidor: o navegador não escolhe a parte nem as props. Por isso só dados
  simples (texto, número, booleano, `null`, listas e objetos); `children`, funções e datas são recusados. Props
  diferentes são partes diferentes: `<Favorite productId={1} />` e `<Favorite productId={2} />` na mesma lista funcionam.
- **Na navegação por link** a página chega do cache (ou do CDN) e as partes vêm num segundo pedido, só de quem pediu:
  `/produto/7.parts.rsc`. Uma parte no `_layout` continua na tela de uma página para a outra.
- **Ela se atualiza** quando a página muda, depois de uma Server Action, depois de uma gravação pelo `api` do Eden e quando
  alguém entra ou sai, em qualquer aba. Gravou com `fetch` puro? Chame `refresh()` (`../framework/navigation`). Na troca de login o que era da outra pessoa some na hora.
- **Se a parte falha**, ou chama `notFound()`, fica o `fallback` e o erro vai para o log; o resto da página e as outras
  partes seguem. `redirect()` leva à outra página.
- **Uma parte que demora** não segura a página nem as outras partes: cada uma aparece quando fica pronta.
- **Numa página com `cache = false`** a mesma parte é montada no lugar, com a página, sem `fallback` nem segundo pedido.
- **Dentro de `cachedComponent()` ou `cached()` ela lança**: o trecho guardado é igual para todos. Ponha a parte fora dele.
  O contrário pode: uma parte chama `cached()` e `cachedComponent()`, que continuam sem enxergar quem pediu.

O que muda no cache:

| Pedido                                  | O servidor                                   | `Cache-Control`     |
| --------------------------------------- | -------------------------------------------- | ------------------- |
| HTML da página (`/produto/7`)           | cópia guardada + as partes de quem pediu     | `private, no-store` |
| página na navegação (`/produto/7.rsc`)  | cópia guardada, igual para todos             | `public`            |
| partes na navegação (`….parts.rsc`)     | só as partes, montadas para quem pediu       | `private, no-store` |

- O HTML de uma página com parte pessoal **não vai para o CDN nem vira 304**, mesmo para o anônimo: ele leva algo de
  quem pediu. O servidor continua sem montar a página. Uma parte no `_layout` da raiz faz isso com o site inteiro: se o
  CDN importa, deixe a moldura sem parte pessoal e peça o dado no navegador (`useSessionUser()`).
- A parte roda a cada visita, para cada pessoa: o que for caro nela, guarde com `cached()`, passando o id da pessoa
  como argumento.
- A troca de login é percebida pelo cookie que o login do modelo grava (`app/shared/login-cookie.ts`). Com um login
  seu, que não o grave, chame `refresh()` (`../framework/navigation`) depois de entrar e de sair.

O que o framework garante, e o que continua com você:

- **O que a parte devolve só vai na resposta de quem pediu.** A cópia guardada, a do build e a que vai para o CDN levam
  só o `fallback`, e a resposta com a parte nunca sai `public`.
- **O que é guardado para todos não enxerga quem pediu.** A página em cache, `cached()` e `cachedComponent()` são
  calculados sem cookie, sem `Authorization`, sem a query e fora de todo contexto de quem disparou o cálculo: o do
  pedido, o do render do React (uma leitura memorizada com o `cache()` do React pela parte não é reaproveitada lá
  dentro) e o `AsyncLocalStorage` que o seu app puser em volta do pedido.
- **`cached()` e `cachedComponent()` criados dentro da parte não guardam nada**, com um aviso no console: a função
  roda a cada chamada, só para quem chamou.
- **No navegador**, a parte só aparece para o login para o qual foi montada: se alguém entra ou sai em outra aba,
  mesmo antes de o JavaScript da página carregar, fica o `fallback` até chegar a de quem está.
- **Continua com você** o que nenhum framework separa: uma variável de módulo (`let ultimo = ...`, um `Map` global)
  que a parte grava é de todos os pedidos; um `cached()` do topo do módulo guarda o que a função devolve para
  aqueles argumentos, então o que identifica a pessoa tem de ser argumento; e o texto que a parte devolve é o que a
  pessoa vê, inclusive o que você puser nele por engano.
- Os testes do framework conferem as quatro primeiras com carga, com um CDN que guarda tudo na frente e com uma página
  de controle que vaza de propósito.

- Num projeto criado antes da 1.26.0, o `upgrade` traz os arquivos de `app/client/src/framework/` de que a parte
  pessoal precisa (`personal.tsx`, `PersonalPart.tsx` e as mudanças em `entry.rsc.tsx`, `entry.browser.tsx`,
  `render-route.tsx`, `router.ts`, `navigation.ts`, `payload.ts` e `boundaries.tsx`).

## Dado: `cached`

```ts
// app/server/services/posts.ts — defina no TOPO do módulo
import { cached, revalidateTag } from '@server/cache'

export const getPost = cached((slug: string) => db.query.posts.findFirst({ where: eq(posts.slug, slug) }), {
  key: 'post',
  tags: (slug) => ['posts', `post:${slug}`],
})

export async function updatePost(slug: string, data: PostInput) {
  await db.update(posts).set(data).where(eq(posts.slug, slug))
  await revalidateTag(`post:${slug}`)
}
```

- Chame em server components, controllers ou Live Components: `await getPost('ola')`.
- **A página herda as tags e o prazo** dos dados que leu. `revalidateTag('post:ola')` descarta o
  dado e a página, mesmo que ela não declare nada.
- Prazo: com `tags`, não vence; com `revalidate`, vence em N segundos; sem os dois, `RSC_CACHE_TTL`.
- Chamadas simultâneas fazem um cálculo. Erro não é guardado, nem a página que o tratou.
- Se o dado for invalidado durante o cálculo, ele é refeito antes de ser entregue.
- Funciona também em dev. Lá, salvar o arquivo descarta o que o código antigo calculou.
- Aceita dados simples, `Date`, `Map`, `Set` e `bigint`. Instância de classe dá erro: converta antes.
- `revalidatePath('/blog')` remonta a página (em todos os [idiomas](./i18n.md)), mas **não** descarta os dados de `cached()`.

### Dado de usuário

O que `cached` guarda é compartilhado por todos. Os argumentos entram na chave; variáveis
capturadas de fora, não.

```ts
// ERRADO: todos receberiam os pedidos da primeira pessoa
const orders = cached(() => ordersOf(user.id), { key: 'orders', tags: ['orders'] })

// CERTO: uma cópia por pessoa
const getOrders = cached((userId: string) => ordersOf(userId), {
  key: 'orders',
  tags: (userId) => [`orders:${userId}`],
})
```

Criar um `cached` durante o render gera um aviso no console por esse motivo. Se o render é o de uma
pessoa (página com `cache = false` ou parte pessoal), ele também **não guarda nada**: a função roda a
cada chamada. Defina-o no topo do módulo. Página que mostra dado de uma pessoa deve ter
`export const cache = false`, ou pôr esse dado numa parte pessoal.

Dentro de `cached`, uma função memorizada com o `cache()` do React é chamada de novo: o que o render
de quem pediu já tinha lido não é reaproveitado ali.

## Ouvir a invalidação no servidor: `onRevalidate`

A página remontada só chega a quem abrir depois. Para quem já está com a tela aberta, um Live Component ouve a
mesma tag e busca o dado de novo:

```ts
// app/server/live/LiveOrders.ts
import { LiveComponent } from '@core/types/types'
import { cached, onRevalidate, revalidateTag } from '@server/cache'

const getOrders = cached(() => db.query.orders.findMany(), { key: 'orders', tags: ['pedidos'] })

export class LiveOrders extends LiveComponent<typeof LiveOrders.defaultState> {
  static componentName = 'LiveOrders'
  static updatableFields = [] as const
  static defaultState = { orders: [] as Order[] }
  static publicActions = ['add'] as const
  private stop = () => {}

  protected onMount() {
    this.stop = onRevalidate(['pedidos'], () => this.load())
    return this.load()
  }
  protected onDestroy() {
    this.stop() // sem isto o componente continua ouvindo depois que a pessoa saiu
  }
  private async load() {
    this.state.orders = await getOrders()
  }
  async add(order: NewOrder) {
    await db.insert(orders).values(order)
    await revalidateTag('pedidos')
    await this.load() // senão a resposta chega antes do dado novo, e a tela pisca o antigo
  }
}
```

- Quem chama `revalidateTag('pedidos')` pode ser uma rota, uma Server Action, uma tarefa ou outro componente.
- A função roda até 50 ms depois: várias invalidações seguidas (importar 100 pedidos) viram uma chamada, e a
  seguinte só começa quando a anterior termina. Erro vai para o log.
- Ela roda fora de qualquer pedido: não enxerga quem invalidou. Use `this.$auth` do componente.
- Busque com `cached()`: mil componentes ouvindo a mesma tag fazem mil chamadas, mas uma consulta só, e uma busca que
  já estava em andamento não entrega dado de antes da invalidação. Dado igual para todos? Prefira um componente
  `singleton`.
- Queda de conexão não precisa de cuidado: o `onMount` roda de novo na volta e busca o dado do momento.
- "Buscar tudo de novo" não manda tudo: numa lista cujos itens têm `id`, só o que mudou vai ao navegador.
- Vale no processo que chamou `revalidateTag`. Com várias instâncias, só os componentes da mesma instância ouvem.

### Estado de um Live Component

`liveState(Componente)`, de `@server/page`, põe no primeiro HTML o estado atual de um Live Component
`singleton`. A página que o chama fica guardada por no máximo 1 segundo (`s-maxage=1`), sem
`revalidateTag`: um contador que muda 20 vezes por segundo remontaria a página 20 vezes. Detalhes e
limites em [Live Components](./live-components.md), "The First HTML With the Current Value".

Em toda página com dado que tem prazo, o `stale-while-revalidate` enviado ao CDN não passa desse prazo.

## Trecho: `cachedComponent`

Guarda o resultado de um server component. Importe do caminho próprio, só em server components:

```tsx
import { cachedComponent } from '@server/cache/component'

const Comments = cachedComponent(
  async ({ slug }: { slug: string }) => <ul>{(await loadComments(slug)).map(/* ... */)}</ul>,
  { key: 'comments', tags: ({ slug }) => [`comments:${slug}`] },
)
```

As props são a chave: só dados simples, sem `children` nem funções. Client components dentro do
trecho funcionam. Não coloque server actions que capturam variáveis dentro dele.

## Páginas prontas no build

`bun run build` gera o HTML e o `.rsc` de toda página de endereço fixo. Uma página dinâmica entra
com `staticParams`:

```tsx
// pages/blog/[slug].tsx
export const staticParams = async () => (await getPosts()).map(({ slug }) => ({ slug }))
// catch-all, pages/docs/[...rest].tsx: export const staticParams = [{ rest: ['guia', 'inicio'] }]
```

- Produção liga respondendo com elas, sem render. Endereço fora da lista é montado na visita.
- Logo depois de ligar, elas são **remontadas em segundo plano** (até 200; as demais, após a primeira
  visita), porque o dado pode ter mudado desde o build. Se a remontagem falhar, a do build continua.
- `revalidateTag`, `revalidatePath` e prazo valem sobre elas; o prazo conta de quando o servidor ligou.
- Um build novo nunca lê página nem dado guardado pelo anterior, mesmo com Redis ou disco em comum.
- `notFound()` e `redirect()` não são guardados: a página fica para a visita, e o build avisa.
- Se uma página falha (erro, status 500, dado que não carregou, mais de 60 s), o build
  quebra e diz qual foi e por quê.

**A página precisa de algo que o build não tem** (banco, variável de ambiente)? Escolha:

| Quero                      | Como                                                                                     |
| -------------------------- | ---------------------------------------------------------------------------------------- |
| Essa página só em produção | `export const prerender = false` (o servidor a prepara ao ligar, se o endereço for fixo) |
| Nenhuma página no build    | `RSC_PRERENDER=false bun run build` (ex.: `docker build` sem acesso ao banco)            |
| Nunca guardar              | `export const cache = false`                                                             |

O `Dockerfile` gerado em `dist/` leva `app/client/dist`, onde essas páginas ficam.

## Várias instâncias

Com o driver em memória, invalidar vale para o processo que chamou. Com driver compartilhado
(Redis), vale para todos, inclusive quando quem chama roda em `backend-only`. A comparação é por
horário: mantenha os relógios sincronizados.
