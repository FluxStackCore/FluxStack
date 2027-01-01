# Tutorial: do zero ao deploy

Um mural de recados: quem tem conta escreve, todos leem, e quem está com a página aberta vê o recado novo chegar. No
caminho passam banco, página, formulário, login, API, tempo real, teste e publicação, cada um do jeito que os outros guias
detalham. Leva cerca de uma hora.

Você precisa do [Bun](https://bun.sh/docs/installation) 1.2 ou mais novo. Para o último passo, do Docker.

## 1. Criar o projeto

```bash
bunx create-fluxstack mural --empty --db sqlite
cd mural
bun run dev
```

- `--empty` deixa os exemplos de fora: ficam a página inicial, o login pela API e as rotas de saúde.
- `--db sqlite` guarda contas e sessões num arquivo (`data/app.sqlite`). Sem ele, somem a cada reinício.
- Se ele perguntar o modo de renderização, fique com SSR (RSC), o padrão: é o deste tutorial.

Abra <http://localhost:3000>. A página que aparece é `app/client/src/pages/index.tsx`; a documentação da API está em
`/swagger`. Deixe o `bun run dev` ligado: ele recarrega o que você salvar.

Onde fica cada coisa:

```
app/client/src/pages/   uma página por arquivo
app/client/src/live/    a parte de tela dos Live Components (crie a pasta no passo 7)
app/server/             rotas, banco, login, Live Components
config/                 configuração lida do .env
```

O framework é o pacote `fluxstack`, em `node_modules`: o que se importa de `@core/...` vem dele.

## 2. Uma tabela

Toda mudança no banco é um arquivo `.sql` novo, aplicado quando o servidor liga. A 0001 e a 0002, das contas, vieram com o projeto:

```sql
-- app/server/db/migrations/0003_recados.sql
CREATE TABLE recados (
  id INTEGER PRIMARY KEY,
  autor TEXT NOT NULL,
  texto TEXT NOT NULL,
  criado_em TEXT NOT NULL DEFAULT (datetime('now'))
);
```

Ao salvar o arquivo, o `bun run dev` religa o servidor e aplica a migração. O terminal mostra
`Migração aplicada: app/0003_recados.sql`. Detalhes: [Banco de dados](../resources/database.md#migrações).

## 3. Ler e gravar

O acesso aos dados fica num módulo do servidor, que a página, a ação, a rota e o Live Component vão usar:

```ts
// app/server/recados.ts
import { cached, revalidateTag } from '@server/cache'
import { db } from '@server/db'

export interface Recado {
  id: number
  autor: string
  texto: string
}

/** Os 50 mais novos. Fica guardado até alguém chamar revalidateTag('recados'). */
export const listarRecados = cached(
  async () => db().query<Recado, []>('SELECT id, autor, texto FROM recados ORDER BY id DESC LIMIT 50').all(),
  { key: 'recados', tags: ['recados'] },
)

export async function gravarRecado(autor: string, texto: string): Promise<void> {
  db().query('INSERT INTO recados (autor, texto) VALUES (?, ?)').run(autor, texto)
  await revalidateTag('recados') // descarta a lista guardada e as páginas que a leram
}
```

`cached()` guarda o resultado para todos os pedidos; `revalidateTag()` é como ele se renova. Não há prazo para acertar.

## 4. A página

O nome do arquivo é o endereço. A página roda no servidor e chama os dados direto:

```tsx
// app/client/src/pages/recados/index.tsx
import { listarRecados } from '@server/recados'

export const title = 'Recados'
export const cache = { tags: ['recados'] }

export default async function RecadosPage() {
  const recados = await listarRecados()
  return (
    <section className="mx-auto max-w-3xl px-4 py-16 text-gray-300">
      <h1 className="text-3xl font-semibold text-white">Recados</h1>
      <ul className="mt-6 space-y-2">
        {recados.map((recado) => (
          <li key={recado.id}>
            <strong className="text-white">{recado.autor}:</strong> {recado.texto}
          </li>
        ))}
      </ul>
    </section>
  )
}
```

Abra `/recados`: a lista está vazia, e "Recados" já apareceu no menu (ele sai das páginas que existem).

**A regra que mais surpreende:** o HTML de uma página é igual para todos e fica guardado. `export const cache = { tags }` diz
como ele se renova. Nada de quem está logado entra nele; o que é da pessoa a tela pede depois, no navegador, como no passo 6.
Para uma página montada para cada pessoa, veja [Página por pessoa](../resources/page-cache.md#página-por-pessoa).

## 5. O formulário

Uma Server Action é uma função do servidor que o formulário chama, sem rota e sem `fetch`:

```ts
// app/client/src/pages/recados/actions.ts
'use server'
import { parseInput, t } from '@server/action'
import { currentUser } from '@server/auth/action'
import { gravarRecado } from '@server/recados'

export interface RecadoState {
  error?: string
}

const NovoRecado = t.Object({
  texto: t.String({ pattern: '\\S', maxLength: 280, error: 'Escreva um recado de até 280 letras.' }),
})

export async function deixarRecado(_state: RecadoState, form: FormData): Promise<RecadoState> {
  // Uma Server Action é um endpoint público: quem é e o que mandou se conferem aqui dentro.
  const user = await currentUser()
  if (!user) return { error: 'Entre na sua conta para deixar um recado.' }
  const input = parseInput(NovoRecado, form)
  if (!input.ok) return { error: input.errors.texto ?? 'Recado inválido.' }
  await gravarRecado(user.toJSON().name ?? 'Sem nome', input.data.texto.trim())
  return {}
}
```

O formulário usa estado do React, então é um arquivo `'use client'`:

```tsx
// app/client/src/pages/recados/RecadoForm.tsx
'use client'
import { useActionState } from 'react'
import { deixarRecado } from './actions'

export function RecadoForm() {
  const [state, action, pending] = useActionState(deixarRecado, {})
  return (
    <form action={action} className="mt-6 flex gap-2">
      <input name="texto" aria-label="Recado" maxLength={280} className="flex-1 rounded border border-white/20 bg-transparent px-3 py-2" />
      <button disabled={pending} className="rounded bg-white px-4 py-2 font-semibold text-black disabled:opacity-60">
        Enviar
      </button>
      {state.error && <p role="alert">{state.error}</p>}
    </form>
  )
}
```

Na página, importe-o e ponha-o logo abaixo do `<h1>`:

```tsx
import { RecadoForm } from './RecadoForm'
// ...
      <h1 className="text-3xl font-semibold text-white">Recados</h1>
      <RecadoForm />
```

Envie um recado: a resposta é "Entre na sua conta para deixar um recado." Falta o login.

Arquivos que começam com maiúscula (`RecadoForm.tsx`) ou com `_` não viram página; `actions.ts` também não, porque só `.tsx`
vira. Detalhes: [Server Actions](../resources/server-actions.md).

## 6. Contas

As contas já existem no servidor (`app/server/auth/`); falta a tela. Duas ações:

```ts
// app/client/src/pages/entrar/actions.ts
'use server'
import { parseInput, t } from '@server/action'
import { ACCOUNT_LIMITS, actionGuard, login, register } from '@server/auth/action'
import { redirect } from '../../framework/control-flow'

export interface EntrarState {
  error?: string
}

const Conta = t.Object({
  name: t.Optional(t.String({ maxLength: ACCOUNT_LIMITS.name })),
  email: t.String({ format: 'email', maxLength: ACCOUNT_LIMITS.email, error: 'Informe um e-mail válido.' }),
  password: t.String({ minLength: 6, maxLength: ACCOUNT_LIMITS.password, error: 'A senha tem de 6 a 72 letras.' }),
})

/** Com nome, cria a conta; sem nome, entra numa que já existe. */
export async function entrar(_state: EntrarState, form: FormData): Promise<EntrarState> {
  const input = parseInput(Conta, form)
  if (!input.ok) return { error: Object.values(input.errors)[0] ?? 'Dados inválidos.' }
  const { name, email, password } = input.data
  const result = name?.trim() ? await register({ name, email, password }) : await login({ email, password })
  if (result.ok) redirect('/recados')
  if (result.retryAfter !== undefined) return { error: `Muitas tentativas. Espere ${result.retryAfter} segundos.` }
  return { error: name?.trim() ? 'Este e-mail já está em uso.' : 'E-mail ou senha incorretos.' }
}

export async function sair(): Promise<void> {
  await actionGuard().logout()
  redirect('/recados')
}
```

`login()` e `register()` já limitam as tentativas e gravam o cookie de sessão.

```tsx
// app/client/src/pages/entrar/EntrarForm.tsx
'use client'
import { useActionState } from 'react'
import { useSessionUser } from '../../hooks/useSessionUser'
import { entrar, sair } from './actions'

const campo = 'block w-full rounded border border-white/20 bg-transparent px-3 py-2'

export function EntrarForm() {
  const [state, action, pending] = useActionState(entrar, {})
  const user = useSessionUser()
  if (user) {
    return (
      <form action={sair} className="mt-6">
        Você entrou como {user.name}. <button className="underline">Sair</button>
      </form>
    )
  }
  return (
    <form action={action} className="mt-6 max-w-sm space-y-3">
      <input name="name" placeholder="Nome (só para criar a conta)" aria-label="Nome" className={campo} />
      <input name="email" type="email" required placeholder="E-mail" aria-label="E-mail" className={campo} />
      <input name="password" type="password" required minLength={6} placeholder="Senha" aria-label="Senha" className={campo} />
      {state.error && <p role="alert">{state.error}</p>}
      <button disabled={pending} className="rounded bg-white px-4 py-2 font-semibold text-black disabled:opacity-60">
        Entrar ou criar conta
      </button>
    </form>
  )
}
```

```tsx
// app/client/src/pages/entrar/index.tsx
import { EntrarForm } from './EntrarForm'

export const title = 'Entrar'

export default function EntrarPage() {
  return (
    <section className="mx-auto max-w-3xl px-4 py-16 text-gray-300">
      <h1 className="text-3xl font-semibold text-white">Entrar</h1>
      <EntrarForm />
    </section>
  )
}
```

`useSessionUser()` é a regra do passo 4 na prática: o HTML de `/entrar` não sabe quem você é, e a tela pergunta ao servidor
depois de carregar. Crie uma conta em `/entrar` e deixe um recado: ele aparece na hora, porque a resposta da ação já traz a
página remontada.

Reinicie o servidor: a conta e o recado continuam lá.

## 7. Tempo real

Abra `/recados` em dois navegadores e envie um recado num deles. O outro só o vê ao recarregar. Um Live Component resolve: é
uma classe no servidor cujo estado chega sozinho a todas as telas abertas.

```ts
// app/server/live/LiveMural.ts
import { LiveComponent } from '@core/types/types'
import { onRevalidate } from '@server/cache'
import { listarRecados, type Recado } from '@server/recados'

export class LiveMural extends LiveComponent<typeof LiveMural.defaultState> {
  static componentName = 'LiveMural'
  static singleton = true // uma instância para todos que estão com a tela aberta
  static publicActions = [] as const // o navegador não chama nada: só assiste
  static updatableFields = [] as const // nem grava no estado
  static defaultState = { recados: [] as Recado[] }

  private parar = () => {}

  protected async onMount() {
    this.parar = onRevalidate(['recados'], () => this.carregar())
    await this.carregar()
  }

  protected onDestroy() {
    this.parar()
  }

  private async carregar() {
    this.state.recados = await listarRecados()
  }
}
```

`onRevalidate` ouve a mesma tag que o `gravarRecado` invalida. Não importa quem gravou: a ação, uma rota ou uma tarefa.

```tsx
// app/client/src/live/Mural.tsx
'use client'
import { Live } from '@/core/client'
import { LiveMural } from '@server/live/LiveMural'
import type { Recado } from '@server/recados'

/** `iniciais` vem da página e já sai no HTML; depois de conectar, vale a lista do servidor. */
export function Mural({ iniciais }: { iniciais: Recado[] }) {
  const mural = Live.use(LiveMural)
  const recados = mural.$ready ? mural.$state.recados : iniciais
  return (
    <ul className="mt-6 space-y-2">
      {recados.map((recado) => (
        <li key={recado.id}>
          <strong className="text-white">{recado.autor}:</strong> {recado.texto}
        </li>
      ))}
    </ul>
  )
}
```

Crie os dois arquivos primeiro e só depois troque a página, que passa a ficar assim:

```tsx
// app/client/src/pages/recados/index.tsx
import { listarRecados } from '@server/recados'
import { LivePage } from '../../framework/LivePage'
import { Mural } from '../../live/Mural'
import { RecadoForm } from './RecadoForm'

export const title = 'Recados'
export const cache = { tags: ['recados'] }

export default async function RecadosPage() {
  const recados = await listarRecados()
  return (
    <LivePage title="Recados">
      <RecadoForm />
      <Mural iniciais={recados} />
    </LivePage>
  )
}
```

`<LivePage>` abre a conexão (SSE, com queda para HTTP). Envie um recado num navegador: o outro mostra sem recarregar.

- O navegador importa a classe do servidor, mas só recebe o nome, o estado inicial e a lista de actions. O corpo dos métodos
  não sai do servidor.
- A lista inteira é reatribuída, mas só o recado novo trafega: itens com `id` vão por diferença.
- Aqui o navegador não chama nem grava nada. Quando chamar, a action precisa estar em `publicActions`; quando gravar um campo
  (`$field`), ele precisa estar em `updatableFields`.

Detalhes: [Live Components](../resources/live-components.md).

## 8. Uma rota da API

Para um aplicativo, um script ou outro site lerem os recados:

```ts
// app/server/routes/recados.routes.ts
import { Elysia, t } from 'elysia'
import { listarRecados } from '@server/recados'

export const recadosRoutes = new Elysia({ prefix: '/recados', tags: ['Recados'] }).get(
  '/',
  async () => ({ recados: await listarRecados() }),
  {
    response: t.Object({
      recados: t.Array(t.Object({ id: t.Number(), autor: t.String(), texto: t.String() })),
    }),
    detail: { summary: 'Lista os recados', description: 'Os 50 recados mais novos, do mais novo para o mais antigo.' },
  },
)
```

Registre-a em `app/server/routes/index.ts`, no fim da cadeia de `apiRoutes`:

```ts
import { recadosRoutes } from './recados.routes'
// ...
  .use(monitoringRoutes)
  .use(recadosRoutes)
```

`/api/recados` responde, e a rota aparece em `/swagger`. No navegador, o cliente `api` já conhece os tipos dela, sem gerar nada:

```ts
import { api } from '@client/src/lib/eden-api'

const { data, error } = await api.recados.get()
if (error) throw error
data.recados[0]?.autor // string: o tipo vem da rota
```

Detalhes: [Rotas e Eden Treaty](../resources/routes-eden.md).

## 9. Um teste

```ts
// tests/recados.test.ts
import { expect, it } from 'bun:test'
import { deixarRecado } from '@client/src/pages/recados/actions'
import { listarRecados } from '@server/recados'
import { runAction } from '@server/testing'

const recado = (texto: string) => {
  const form = new FormData()
  form.set('texto', texto)
  return form
}

it('recado pede login', async () => {
  const { value } = await runAction(deixarRecado, { args: [{}, recado('Oi')] })
  expect(value).toEqual({ error: 'Entre na sua conta para deixar um recado.' })
})

it('o recado sai com o nome de quem entrou', async () => {
  const user = { name: 'Ana', email: 'ana@exemplo.com' }
  expect(await runAction(deixarRecado, { user, args: [{}, recado('Bom dia')] })).toEqual({ value: {} })
  expect((await listarRecados())[0]).toMatchObject({ autor: 'Ana', texto: 'Bom dia' })
})
```

```bash
bun test            # o banco dos testes é novo e na memória: o seu não é tocado
bunx tsc --noEmit   # tipos
bun run lint
```

## 10. Rodar como em produção

```bash
bun run build
bun run start
```

O build confere os tipos, monta as páginas de endereço fixo e escreve tudo em `dist/`. Em produção o cache de página liga:
`/recados` é montada uma vez e servida a todos até o próximo recado.

## 11. Publicar

O projeto já traz um `Dockerfile` na raiz. Numa máquina sua:

```bash
docker build -t mural .
docker run -d --name mural -p 3000:3000 --restart unless-stopped \
  -v mural-dados:/app/data -v mural-envios:/app/uploads \
  -e LIVE_STATE_SECRET=$(openssl rand -hex 32) \
  -e RSC_ACTIONS_KEY=$(openssl rand -base64 32) \
  mural
```

- **Os volumes guardam o banco e os arquivos enviados.** Sem eles, somem com o contêiner.
- **Os dois segredos** servem para quem está com o site aberto não perder a tela numa troca de versão. Gere uma vez e guarde:
  no exemplo acima eles mudam a cada `docker run`. Nenhum segredo vai na imagem nem no Git.
- **HTTPS é obrigatório fora de `localhost`:** em produção o cookie de login só vale em HTTPS. Ponha um proxy na frente
  (Caddy, nginx) e defina `TRUST_PROXY=true`.
- **A plataforma pergunta em `/api/ready`** se o servidor pode receber visitas. O projeto com `--db sqlite` já confere o banco ali.
- **O build não vê o volume.** Dentro do `docker build` o banco está vazio, e `/recados` é montada sem recados; o servidor a
  remonta logo depois de ligar. Uma página que quebra sem os dados de verdade pede `export const prerender = false`.

Em Coolify, Railway, Render ou Fly.io, aponte a plataforma para o repositório: ela acha o `Dockerfile`. O que configurar em cada
uma, a troca de versão sem perder pedidos e a memória do build estão em [Publicar o site](../resources/deploy.md).

## Para onde ir agora

| Quero                                        | Leia                                                                 |
| -------------------------------------------- | -------------------------------------------------------------------- |
| Layouts, telas de erro, títulos, imagens     | [Páginas](../reference/routing.md)                                   |
| Página só para quem entrou                   | [Página por pessoa](../resources/page-cache.md#página-por-pessoa)    |
| Receber arquivo num formulário               | [Server Actions](../resources/server-actions.md#arquivo-no-formulário) |
| Chat, salas, campos que sincronizam          | [Live Components](../resources/live-components.md), [salas](../resources/live-rooms.md) |
| Mandar e-mail depois da resposta, cron       | [Tarefas em segundo plano](../resources/background-jobs.md)          |
| Proteger rotas da API, papéis                | [Login na API](../resources/rest-auth.md), [no Live](../resources/live-auth.md) |
| Métricas e erros em produção                 | [Monitoramento](../resources/monitoring.md)                          |
| Venho do Next.js                             | [Vindo do Next.js](./vindo-do-next.md)                               |
