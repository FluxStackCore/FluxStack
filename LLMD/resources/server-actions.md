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
apareça para ela. Os tipos do TypeScript não existem em tempo de execução. Ela também é aceita em **qualquer** endereço de página:
uma [regra de pedido](./request-rules.md#isto-não-é-a-permissão) para `/painel` não protege as ações dessa página. Dentro de cada ação:

1. confira quem é (`currentUser()`) e se ela pode mexer **naquele** registro;
2. valide a entrada: `parseInput(schema, formData | objeto)` devolve só os campos do schema, já convertidos;
3. limite a frequência do que é caro: `getRateLimiter().hit(chave, segundos)`;
4. não repasse a `redirect()` um endereço vindo da pessoa sem conferir que é do seu site;
5. devolva só o que a pessoa pode ver. O retorno vai inteiro para o navegador.

O valor chega no tipo que o schema diz, com o limite conferido: `t.Numeric({ minimum: 1 })` e `t.Number({ minimum: 1 })` devolvem um
número a partir de 1, `t.Integer()` recusa `1.5`, `t.BooleanString()` e `t.Boolean()` aceitam caixa marcada, `t.Date()` devolve uma
data, `t.Files()` devolve sempre uma lista, e `t.ObjectString({ ... })` lê um campo em JSON. Um `<input type="datetime-local">` não diz
o fuso e é recusado por `t.Date()`: receba-o com `t.String()` e converta no fuso do seu site.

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

## Arquivo no formulário

Valide com `t.File` no schema e grave com `saveUpload`, que devolve o endereço público do arquivo:

```ts
// app/client/src/pages/perfil/_actions.ts
'use server'
import { actionRequest, parseInput, saveUpload, t } from '@server/action'
import { getRateLimiter } from '@server/auth'

const Profile = t.Object({
  name: t.String({ minLength: 1, error: 'Diga o seu nome.' }),
  photo: t.Optional(t.File({ type: 'image', maxSize: '2m', error: 'Envie uma imagem de até 2 MB.' })),
})

export interface ProfileState {
  errors?: Record<string, string>
  photo?: string
}

export async function saveProfile(_state: ProfileState, form: FormData): Promise<ProfileState> {
  // Sem isto, um formulário aberto a todos é um jeito de encher o disco: 20 envios por hora de cada endereço.
  if ((await getRateLimiter().hit(`perfil:${actionRequest().ip}`, 3600)) > 20) {
    return { errors: { photo: 'Muitos envios. Tente de novo mais tarde.' } }
  }
  const input = parseInput(Profile, form)
  if (!input.ok) return { errors: input.errors }
  const photo = input.data.photo && (await saveUpload(input.data.photo, { folder: 'fotos' }))
  // photo: '/api/uploads/fotos/3f9c…e1.png', ou undefined se o campo ficou em branco. Guarde no banco.
  return { photo }
}
```

```tsx
// app/client/src/pages/perfil/ProfileForm.tsx
'use client'
import { useActionState } from 'react'
import { saveProfile } from './_actions'

export function ProfileForm() {
  const [state, action, pending] = useActionState(saveProfile, {})
  return (
    <form action={action}>
      <input name="name" />
      <input name="photo" type="file" accept="image/*" />
      {state.errors?.photo && <p role="alert">{state.errors.photo}</p>}
      <button disabled={pending}>Salvar</button>
      {state.photo && <img src={state.photo} alt="" width={96} height={96} />}
    </form>
  )
}
```

- **`saveUpload(file, { folder })` só grava.** Tipo e tamanho ficam no schema, num lugar só. O nome do arquivo é sorteado, e o que
  veio do navegador nunca é usado. A extensão sai de uma lista fixa (imagens, PDF, texto, CSV, JSON, ZIP, áudio, vídeo, `.docx`,
  `.xlsx`); tipo fora dela é gravado sem extensão e baixado como arquivo comum.
- **`folder` é escrito no código**, com letras, números, `-`, `_` e `/`. Não monte com valor do formulário: `..`, barra no começo e
  `\` são recusados com erro.
- **Onde fica:** na pasta de envios (`uploads/`, ou `STATIC_UPLOADS_DIR`), servida em `/api/uploads/*`. No Docker, é o volume
  `/app/uploads`. Trocar a foto não apaga a antiga: guarde o endereço e apague o arquivo você mesmo.
- **Limite do envio inteiro:** acima de `RSC_ACTIONS_MAX_BODY_BYTES` (1 MB por padrão) o servidor para de ler e responde 413. A ação nem
  roda, e a pessoa vê um aviso, com o formulário ainda preenchido. Defina a variável como o maior arquivo aceito mais uma folga
  (`RSC_ACTIONS_MAX_BODY_BYTES=3145728` para arquivos de até 2 MB) e deixe o `maxSize` do schema abaixo dela: assim o arquivo
  um pouco grande vira erro no campo.
- **O tipo é o que o navegador declarou**, e pode ser mentira. O servidor entrega os envios com `nosniff` e força o download de
  HTML e SVG, então um arquivo falso não roda como página. Se o conteúdo importa (foto de documento), abra-o com uma biblioteca
  de imagem antes de aceitar.
- **Cota:** `saveUpload` não conta o que cada pessoa já enviou. Em formulário público, limite as tentativas na ação, como acima;
  em formulário de quem entrou, use o id da conta na chave (`perfil:${user.getAuthId()}`).
- **Anexo que nem todos podem ver** (contrato, documento): grave com `savePrivateUpload`, fora da pasta pública (`data/private`, ou `PRIVATE_UPLOADS_DIR`).
  Ele devolve uma chave, para guardar no banco, e o arquivo só sai por uma rota sua:

```ts
const key = await savePrivateUpload(input.data.contract, { folder: 'contratos' })

// app/server/routes/contracts.ts
import { Elysia, t } from 'elysia'
import { privateUpload } from '@server/action'
import { auth } from '@server/auth'

export const contractRoutes = new Elysia().use(auth()).get(
  '/contracts/:id/file',
  async ({ params, user, status }) => {
    const contract = findContract(params.id)
    if (!contract || contract.ownerId !== user.getAuthId()) return status(404, { success: false, error: 'NOT_FOUND' })
    return (await privateUpload(contract.file)) ?? status(404, { success: false, error: 'NOT_FOUND' })
  },
  {
    params: t.Object({ id: t.Numeric() }),
    response: { 200: t.File(), 404: t.Object({ success: t.Literal(false), error: t.String() }) },
    detail: { summary: 'Baixar o contrato', description: 'Só para o dono.', tags: ['Contratos'] },
  },
)
```

- Arquivo grande, com barra de progresso: [envio pelo Live](./live-upload.md).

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
- Contas e sessões ficam na memória ou, num projeto `--db sqlite` ou `--db postgres`, no banco dos testes, que é novo a cada
  execução: uma tabela com `REFERENCES users (id)` funciona. No Postgres ele é o `app_test`, e precisa do servidor do banco no ar:
  ver [Postgres pronto](./database.md#postgres-pronto). Para outras, chame `initAuth({ provider, sessionStore })` antes. Um e-mail que já existe entra na
  conta dele: crie-a antes se ela precisa de um papel.
- **Não defina `SQLITE_FILE` no `.env`**: o `bun test` lê esse arquivo, e os testes gravariam no banco do seu dia a dia. O mesmo vale
  para `STATIC_UPLOADS_DIR`: sem ela, o que `saveUpload` grava nos testes vai para uma pasta temporária, apagada no fim.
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
