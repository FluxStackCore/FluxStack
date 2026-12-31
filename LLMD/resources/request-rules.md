# Regras de pedido (`proxy`)

Um lugar só para redirecionar, responder antes da página e pôr cabeçalhos. A mesma regra vale na primeira visita, na
navegação pelos links, nas Server Actions e na API.

```ts
// app/server/proxy.ts
import { defineProxy } from '@core/server/proxy'
import { currentUser } from '@server/page'

export const proxy = defineProxy(async ({ path, redirect, next }) => {
  if (path === '/blog-antigo') return redirect('/blog', 308)
  if (path.startsWith('/painel') && !(await currentUser())) return redirect('/entrar')
  return next({ headers: { 'X-Frame-Options': 'DENY' } })
})
```

```ts
// app/server/index.ts
import { proxy } from './proxy'

framework.use(proxy)
```

## Isto não é a permissão

O `proxy` leva quem não entrou para a tela de login. **Quem pode ver ou fazer o quê se confere em outro lugar: na página, na
Server Action, na rota da API e no Live Component.** A regra olha o endereço, e o endereço não protege isto:

- **Server Action.** Ela é aceita em **qualquer** endereço de página: quem escolhe a função é um cabeçalho do pedido, não o
  caminho. Quem não pode abrir `/painel` envia a ação de `/painel` para `/`, e a regra não a vê.
- **Live Component.** O pedido vai para `/api/live/*`, qualquer que seja a página em que ele está.
- **Página guardada em arquivo ou CDN seu**, na frente do servidor: o pedido nem chega aqui.

```ts
'use server'
export async function apagarPedido(id: string) {
  const user = await currentUser()
  if (!user?.getRoles?.().includes('admin')) redirect('/entrar') // esta linha protege; a regra do endereço, não
  await pedidos.apagar(id)
}
```

| O quê          | Onde conferir                                                                                         |
| -------------- | ----------------------------------------------------------------------------------------------------- |
| Página         | `export const cache = false` e `currentUser()` ([página por pessoa](./page-cache.md#página-por-pessoa)) |
| Server Action  | `currentUser()` dentro dela ([regras de segurança](./server-actions.md#regras-de-segurança))          |
| Rota da API    | `.use(auth())` ([REST Auth](./rest-auth.md))                                                          |
| Live Component | `static auth` e `static actionAuth` ([Live Auth](./live-auth.md))                                     |

A ação de uma área fechada, enviada para um endereço aberto, mostra a diferença: a que confere quem é não executa; a que
confia na regra executa para qualquer pessoa.

## O que a regra recebe

| Campo          | O que é                                                                                        |
| -------------- | ---------------------------------------------------------------------------------------------- |
| `path`         | o endereço como o roteador o entende, decodificado: sem `.rsc`, sem o idioma, sem barra no fim |
| `lang`         | o idioma da página, num site com vários                                                        |
| `method`       | `GET`, `POST`...                                                                               |
| `searchParams` | a query                                                                                        |
| `redirect()`   | leva a outro endereço                                                                          |
| `next()`       | segue para a página ou a rota, com ou sem `headers`                                            |

`/painel`, `/painel/`, `/painel.rsc`, `/en/painel`, `/x/../painel` e `/%70ainel` chegam todos como `/painel`. `/pre%C3%A7os` chega
como `/preços`. Compare sempre com `path`, e não com o endereço cru.

`currentUser()` e `pageRequest()` (`cookies`, `headers`, `ip`), de `@server/page`, funcionam aqui como numa página por pessoa. O
`currentUser()` lê o cookie de sessão; para o token `Bearer`, `actionGuard('token').user()`, de `@server/auth/action`.

A regra precisa devolver algo. Se ela lançar um erro ou não devolver nada (um `return` esquecido), o pedido é recusado com 500 e o
erro vai para o log: ninguém passa por engano.

### `redirect(endereço, status?)`

Sem status, 307, ou 303 quando o pedido grava. Num site com idiomas, `redirect('/entrar')` pedido em `/en/painel` leva a
`/en/entrar`; um endereço que já traz o idioma fica como está. Na navegação por link e na ação chamada pela tela não é um 307 que
sai, e sim o formato que o roteador do navegador entende. Você não precisa tratar isso.

### Uma `Response`

Responde no lugar: `return new Response('Voltamos já', { status: 503 })`. Sem `Cache-Control`, sai `private, no-store`.

### `next({ headers })`

Vão na resposta, seja ela página, API, arquivo ou erro. Substituem os que já existem; `Vary` e `Set-Cookie` são acrescentados. Um
`Cache-Control` seu não vale numa resposta que o servidor marcou como `private` ou `no-store`. Dela saem também os headers que falam só
com o CDN (`CDN-Cache-Control`, `Surrogate-Control`, `X-Accel-Expires`), porque ele os põe acima do `Cache-Control`.

## Por onde passa

Passam: páginas, navegação (`.rsc`), Server Actions, `/api/*`, `/swagger`, os arquivos de `public/` e **os enviados
(`/api/uploads/*`)**, que podem ser privados. Para esses, `path` é o arquivo que seria entregue: `fotos%2F..%2Fprivado/a.pdf` chega
como `/api/uploads/privado/a.pdf`.

Não passam: `/assets/*` (o JavaScript e o CSS do site) e a consulta CORS que o navegador faz antes de um pedido a outro
endereço.

- Uma regra para tudo (site em manutenção, por exemplo) pega também `/api/health` e `/api/ready`, que a plataforma consulta, e
  `/api/live/*`. Deixe-os de fora.
- Um POST sem token CSRF é recusado antes da regra.
- A regra roda em **todo** pedido e segura a resposta. Consulte o banco só nos endereços que precisam: `path.startsWith(...) &&
  !(await ...)`, nessa ordem.
- Um arquivo enviado só abre com o nome exato que está no disco. No Windows e no macOS, `/api/uploads/PRIVADO/a.pdf` e as outras escritas
  do mesmo nome respondem 404. Falta um caso: Linux com a pasta num disco que não diferencia maiúsculas (um volume do Docker Desktop, por
  exemplo).
- No modo SPA (`RSC_ENABLED=false`) a troca de tela acontece no navegador, sem pedido: a regra só vale na primeira visita e na API.

## Com o cache de página

A regra roda antes do cache. Quem não pode passar recebe o redirect, e não a cópia guardada; e o resultado da regra nunca é
guardado para outra pessoa.

Se a regra olhou quem pediu (`currentUser()`, `pageRequest()`) e deixou passar, a resposta sai `private, no-cache`, ou
`private, no-store` se a rota não disse nada sobre cache: um CDN a entregaria a quem a regra barraria. O servidor continua usando a cópia dele. Por isso, olhe quem pediu só nos
endereços que precisam, e as outras páginas continuam no CDN.

A página fechada que é igual para todos os que entram pode ficar em cache. A que mostra dado de cada pessoa precisa de
`export const cache = false`.

## Por que não um `onRequest` em `app/server/app.ts`

As páginas respondem antes das rotas do Elysia. Um `onRequest` ali vale para `/api`, e não para as páginas.
