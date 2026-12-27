# Cache: páginas, dados e trechos

Tudo mora no servidor, usa o mesmo driver (`setRscCacheDriver`) e sai pelas mesmas tags.

## Página

```tsx
export const cache = { tags: ['posts'] }      // sem prazo: sai com revalidateTag('posts')
export const cache = { revalidate: 120 }      // prazo em segundos
export const cache = false                    // nunca guarda
```

Sem nada disso, vale `RSC_CACHE_TTL` (60 s). O cache de página só liga em produção; pedidos
com sessão, `Authorization` ou query nunca o usam.

## Dado: `cached`

```ts
// app/server/services/posts.ts — defina no TOPO do módulo
import { cached, revalidateTag } from '@server/cache'

export const getPost = cached(
  (slug: string) => db.query.posts.findFirst({ where: eq(posts.slug, slug) }),
  { key: 'post', tags: (slug) => ['posts', `post:${slug}`] },
)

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
- `revalidatePath('/blog')` remonta a página, mas **não** descarta os dados de `cached()`.

### Dado de usuário

O que `cached` guarda é compartilhado por todos. Os argumentos entram na chave; variáveis
capturadas de fora, não.

```ts
// ERRADO: todos receberiam os pedidos da primeira pessoa
const orders = cached(() => ordersOf(user.id), { key: 'orders', tags: ['orders'] })

// CERTO: uma cópia por pessoa
const getOrders = cached((userId: string) => ordersOf(userId), {
  key: 'orders', tags: (userId) => [`orders:${userId}`],
})
```

Criar um `cached` durante o render gera um aviso no console por esse motivo. Página que mostra
dado de uma pessoa deve ter `export const cache = false`.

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

## Várias instâncias

Com o driver em memória, invalidar vale para o processo que chamou. Com driver compartilhado
(Redis), vale para todos, inclusive quando quem chama roda em `backend-only`. A comparação é por
horário: mantenha os relógios sincronizados.
