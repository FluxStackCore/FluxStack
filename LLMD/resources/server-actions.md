# Server Actions

Função do servidor que a tela chama direto, sem criar rota nem `fetch`. Depois dela, a página volta
atualizada na mesma resposta. Exemplos no app: `pages/blog/` (comentários) e `pages/entrar/` (login).

```ts
// app/client/src/pages/tarefas/actions.ts
'use server'
import { parseInput, t } from '@server/action'
import { currentUser } from '@server/auth/action'
import { revalidateTag } from '@server/cache'
import { redirect } from '../../framework/control-flow'

const NewTask = t.Object({ title: t.String({ minLength: 1, maxLength: 100, error: 'Informe o título.' }) })

export async function addTask(_state: { error?: string }, form: FormData): Promise<{ error?: string }> {
  const user = await currentUser()
  if (!user) redirect('/entrar')
  const input = parseInput(NewTask, form)
  if (!input.ok) return { error: input.errors.title ?? 'Dados inválidos.' }
  await saveTask(user.getAuthId(), input.data.title)
  await revalidateTag('tasks')
  return {}
}
```

```tsx
'use client'
const [state, action, pending] = useActionState(addTask, {})
return <form action={action}><input name="title" />{state.error}<button disabled={pending}>Criar</button></form>
```

Também dá para chamar de um evento (`startTransition(async () => { await like(id) })`), ou declarar a função
dentro de um server component com `'use server'` na primeira linha dela.

## Regras de segurança

**Toda ação é um endpoint público.** Qualquer pessoa pode chamá-la com qualquer valor, mesmo que o botão não
apareça para ela. Os tipos do TypeScript não existem em tempo de execução. Dentro de cada ação:

1. confira quem é (`currentUser()`) e se ela pode mexer **naquele** registro;
2. valide a entrada: `parseInput(schema, formData | objeto)` devolve só os campos do schema, já convertidos;
3. limite a frequência do que é caro: `getRateLimiter().hit(chave, segundos)`;
4. não repasse a `redirect()` um endereço vindo da pessoa sem conferir que é do seu site;
5. devolva só o que a pessoa pode ver. O retorno vai inteiro para o navegador.

Um arquivo `'use server'` publica **todas** as funções que exporta. Deixe auxiliares em outro arquivo.

O framework já faz: conferir a origem do envio, token CSRF nas chamadas por JavaScript, limite de tamanho,
404 para ação desconhecida, erro sem detalhes em produção (o log tem o detalhe e um código, que vai no
`error.digest`) e `no-store` em toda resposta de ação.

### Valores capturados

| Como o valor chega à ação                                     | No HTML                 |
| ------------------------------------------------------------- | ----------------------- |
| Variável de fora usada por ação declarada no server component | cifrado (AES-GCM)       |
| `action.bind(null, valor)` ou `<input type="hidden">`         | **legível e alterável** |

Cifrado não quer dizer autorizado: quem recebeu o formulário pode reenviá-lo. Confira a permissão na ação
mesmo assim. Prefira passar um id e buscar o resto no servidor.

A chave é sorteada em cada build. Instâncias do mesmo build funcionam juntas, mas um formulário aberto antes
de um deploy falha depois dele. Para a chave valer entre builds, defina `RSC_ACTIONS_KEY`
(`openssl rand -base64 32`), igual em todas as instâncias e também no build. Trate-a como segredo.

## Requisição e cookies

```ts
import { actionRequest } from '@server/action'
const { cookies, headers, ip, url } = actionRequest()
cookies.set('tema', 'escuro', { maxAge: 31536000 }) // httpOnly, sameSite=lax e secure (produção) por padrão
```

Só funciona **dentro** da ação. No render e em `cached()` ela lança, porque a página é igual para todos e fica
em cache. Leia o que precisar na ação e passe como argumento, ou faça uma [página por pessoa](./page-cache.md#página-por-pessoa).

Login: `login()`, `register()`, `currentUser()` e `actionGuard()` em `@server/auth/action`, com as mesmas contas e o mesmo
limite de tentativas das rotas `/api/auth`. Usam sempre o guard `session` (cookie), mesmo com `AUTH_DEFAULT_GUARD=token`.
`login()` e `register()` devolvem `{ ok: true, user }` ou `{ ok: false, retryAfter? }`; com `retryAfter`, passou do limite.
Para mostrar na tela quem entrou, use `useSessionUser()`: a página é igual para todos e não pode trazer o nome no HTML.

## Atualizar a tela

- `await revalidateTag('x')` / `await revalidatePath('/x')`: vale para todos, e quem fez a ação já recebe o
  dado novo. Use o `await`: sem ele, a página pode ser montada antes.
- `redirect('/x')`: a página de destino vem na mesma resposta. `notFound()`: mostra a tela 404.
- As ações rodam uma por vez, na ordem em que foram chamadas. Se a pessoa mudar de página durante uma ação, ela
  fica na página nova, que é buscada de novo quando a ação termina.
- No fim da ação o React limpa os campos não controlados do formulário, inclusive o que foi digitado enquanto ela rodava. Se a pessoa pode enviar várias seguidas, guarde o texto em `useState` e limpe-o no envio, ou desabilite os campos com `pending`.
- Servidor sem resposta: o formulário fica como está e um aviso oferece enviar de novo. O envio pode ter chegado, então ação que não pode repetir (pagamento) precisa reconhecer a repetição.
- Deploy com o formulário aberto: a ação roda, a tela recebe o que ela devolveu e um aviso pede para recarregar. Se ela não devolve nada, a página nova abre sozinha.
- Erro lançado num `<form action>` abre o `_error.tsx` da pasta. Para erro esperado, devolva um estado.

## Sem JavaScript

O formulário funciona com um POST comum quando `action` recebe a ação direto, ou a que vem de `useActionState`.
`action={(form) => ...}` precisa de JavaScript; é o caso de quem usa `useOptimistic`. Para mostrar o envio sem
perder isso, use `useFormStatus().data` (ver `pages/blog/CommentForm.tsx`).

Depois do envio o React limpa os campos. Para manter o texto recusado, devolva-o no estado e use `defaultValue`.

Uma rota `POST` do Elysia no mesmo endereço da página tem preferência sobre o formulário sem JavaScript.

## Testar

`runAction` roda a ação num `bun test` com a requisição que ela teria. Exemplo pronto: `tests/blog.test.ts` do projeto criado.

```ts
import { runAction } from '@server/testing'

const { value } = await runAction(addTask, {
  user: { name: 'Ana', email: 'ana@exemplo.com' }, // a conta é criada na primeira vez; sem `user`, ninguém está logado
  args: [{}, form], // os argumentos da ação, com os tipos dela
})
expect(value).toEqual({})
expect(await runAction(addTask, { args: [{}, form] })).toEqual({ redirect: '/entrar' })
```

- O resultado é `{ value }`, `{ redirect: '/destino' }` ou `{ notFound: true }`. Um erro comum sobe: `await expect(...).rejects`.
- `url`, `headers`, `cookies` e `ip` mudam o que `actionRequest()` mostra. Num site com idiomas, `url: '/en/blog'`.
- Contas e sessões ficam na memória. Para outras, chame `initAuth({ provider, sessionStore })` antes. Um e-mail que já existe
  entra na conta dele: crie-a antes se ela precisa de um papel. O que a ação grava no banco continua indo para o banco do `.env`.
- Chamada direto no teste, a ação que usa login ou cookies lança: ela não teria de quem ser.

No navegador, dois usuários ao mesmo tempo são dois contextos do Playwright, cada um com os seus cookies:

```ts
test('a Bia vê o comentário da Ana', async ({ browser }) => {
  const enter = async (name: string) => {
    const page = await (await browser.newContext()).newPage()
    await page.goto('/entrar')
    const form = page.getByRole('form', { name: 'Criar conta' })
    await form.getByLabel('Nome').fill(name)
    await form.getByLabel('E-mail').fill(`${name}-${Date.now()}@exemplo.com`)
    await form.getByLabel('Senha').fill('uma-senha-longa')
    await form.getByRole('button', { name: 'Criar conta' }).click()
    await page.waitForURL('/blog')
    return page
  }
  const [ana, bia] = [await enter('ana'), await enter('bia')]
  await ana.goto('/blog/hello-world')
  await ana.getByRole('textbox', { name: 'Comentário' }).fill('Oi, Bia')
  await ana.getByRole('button', { name: 'Comentar' }).click()
  await expect(ana.getByRole('listitem').filter({ hasText: 'Oi, Bia' })).toBeVisible()
  await bia.goto('/blog/hello-world')
  await expect(bia.getByRole('listitem').filter({ hasText: 'Oi, Bia' })).toBeVisible()
})
```

O endereço do site vai em `baseURL`, no `playwright.config.ts`. Os cadastros por hora têm limite por IP (`AUTH_REGISTRATIONS_PER_HOUR`).

## Configuração

| Variável                      | Padrão            | Uso                                                                             |
| ----------------------------- | ----------------- | ------------------------------------------------------------------------------- |
| `RSC_ACTIONS_MAX_BODY_BYTES`  | 1048576           | Tamanho máximo do envio (413 acima disso). Arquivo grande: use o upload do Live |
| `RSC_ACTIONS_ALLOWED_ORIGINS` | vazio             | Endereços públicos, se o proxy troca o `Host`: `app.com,https://www.app.com`    |
| `RSC_ACTIONS_KEY`             | sorteada no build | Chave dos valores capturados                                                    |

Atrás de proxy que manda `X-Forwarded-Host`, `TRUST_PROXY=true` basta. Envio sem `Origin` é recusado; um
script fora do navegador deve usar uma rota da API.
