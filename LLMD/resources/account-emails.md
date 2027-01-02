# Contas: "esqueci a senha", trocar a senha, confirmar e-mail, cadastro fechado e administrador

As telas vêm prontas. Para pôr no ar faltam duas coisas: dizer por onde o e-mail sai e qual é o endereço do site.

## Pôr no ar

**1. O envio**, em `app/server/auth/mail.ts`. É uma função sua, e nada no framework depende de um serviço:

```ts
// config/mail.config.ts
import { config, defineConfig } from '@core/config/define'
export const mailConfig = defineConfig({ key: config.string('RESEND_API_KEY', '') })
```

```ts
// app/server/auth/mail.ts
import { mailConfig } from '@config/mail.config'

const send: Mailer = async ({ to, subject, text, html }) => {
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { authorization: `Bearer ${mailConfig.key}`, 'content-type': 'application/json' },
    body: JSON.stringify({ from: 'Meu site <oi@meusite.com>', to, subject, text, html }),
  })
  if (!response.ok) throw new Error(`O envio respondeu ${response.status}`)
}

export const mailer: Mailer | null = mailConfig.key ? send : null
```

O `null` quando falta a chave importa: o build, os testes e o desenvolvimento também leem este arquivo, sem o segredo.

Com SMTP (`bun add nodemailer` e `bun add -d @types/nodemailer`), e `url: config.string('SMTP_URL', '')` na configuração:

```ts
import { createTransport } from 'nodemailer'

// SMTP_URL=smtps://usuario:senha@smtp.exemplo.com
const send: Mailer = (message) =>
  createTransport(mailConfig.url).sendMail({ from: 'Meu site <oi@meusite.com>', ...message })

export const mailer: Mailer | null = mailConfig.url ? send : null
```

**2. O endereço do site**, no ambiente do servidor (o do build não basta): `APP_URL=https://meusite.com`.

Sem um dos dois, em produção, o servidor liga com um aviso, e quem pede um link lê que o site não consegue enviar e-mail (a API responde
503). O motivo vai para o log. Em desenvolvimento não falta nada: **o link aparece no terminal**.

Se a função lançar, a [tarefa](./background-jobs.md) tenta de novo: 10 s, 40 s, 2 min 40 s e 10 min 40 s depois. Com as tarefas só na memória, um
reinício nesse intervalo perde a mensagem; com `--db sqlite`, não.

## O que vem pronto

| Tela                              | O que faz                                                                    |
| --------------------------------- | ---------------------------------------------------------------------------- |
| `/entrar`                         | entrar e criar conta; quem se cadastra recebe o link de confirmação          |
| `/entrar/esqueci`                 | pede o link para trocar a senha                                              |
| `/entrar/nova-senha?token=`       | aberta pelo link: troca a senha e encerra as sessões em todos os aparelhos   |
| `/entrar/confirmar-email?token=`  | aberta pelo link: um botão confirma o e-mail                                 |
| `/entrar/desfazer-email?token=`   | aberta pelo aviso ao endereço antigo: desfaz a troca de e-mail e leva a criar senha nova |
| `/conta`                          | e-mail confirmado ou não, pedir o link de novo, trocar o e-mail e a senha    |

São suas: ficam em `app/client/src/pages/entrar/` e `pages/conta/`, e funcionam sem JavaScript. Os textos dos e-mails e o endereço das
páginas que eles abrem estão em `mail.ts`. Um projeto `--empty` não tem as telas: crie as quatro de `pages`, ou mude os endereços ali.

Nas suas Server Actions, de `@server/auth/action`:

```ts
await requestPasswordReset(email)             // { ok: true }, exista a conta ou não; { ok: false, retryAfter } só por excesso do IP
await resetPassword(token, senha)             // true, ou false se o link não vale mais
await requestEmailVerification(user)          // link que confirma o e-mail da conta
await requestEmailVerification(user, novo)    // link que troca o e-mail: só vale depois de aberto
await verifyEmail(token)                      // { ok: true, email } ou { ok: false, reason: 'invalid' | 'taken' }
await undoEmailChange(token)                  // { ok: true, resetToken }: leve a pessoa a criar a senha com ele
await linkWorks('reset', token)               // para a página avisar antes; não gasta o link
await changeOwnPassword(atual, nova)          // { ok: true } ou { ok: false, retryAfter? }; sem retryAfter, a atual está errada
await checkPassword(user, senha)              // a mesma resposta, sem trocar nada
```

Antes de algo sensível (trocar o e-mail, apagar a conta), confira a senha com `checkPassword`, como faz `pages/conta/actions.ts`. São cinco
tentativas por minuto em cada conta, somando todos os usos.

### Trocar a senha estando logado

`changeOwnPassword` pede a senha atual. As outras sessões e tokens da pessoa deixam de valer, e as telas Live abertas neles saem na hora. A sessão de
quem trocou continua, com um cookie novo: uma cópia roubada do antigo também cai. As telas Live dela refazem o login sozinhas.

Pela API, `POST /api/auth/password/change` `{ current, password }`: 403 (`WrongPassword`) se a atual está errada, 429 depois do limite. Com o guard `token`, a
resposta traz um `token` novo, e o que foi usado no pedido não vale mais.

### Quando o e-mail muda

Depois que o endereço novo é confirmado:

- as outras sessões e tokens da pessoa deixam de valer. Fica a do navegador em que o link foi aberto, se ele está logado nessa conta;
- o endereço **antigo**, se estava confirmado, recebe um aviso com o link "Não fui eu, desfazer", que vale 7 dias. Ele volta o e-mail, tira todos da conta,
  anula a senha e leva a criar outra. Funciona mesmo que quem trocou o e-mail tenha trocado também a senha, ou o e-mail de novo;
- durante os 7 dias ninguém mais se cadastra com esse endereço, nem troca para ele. Só a própria conta volta;
- se o endereço antigo **nunca foi confirmado**, ele recebe só o aviso, sem link, sem reserva e com o endereço novo mascarado (`n***@e***.com`). Ele pode ser de um
  desconhecido: a pessoa errou o e-mail no cadastro e corrigiu. Em troca, quem nunca confirmou o e-mail não tem como desfazer sozinho: vale pedir a confirmação.

Pela API: `POST /api/auth/email/undo` `{ token }` devolve `resetToken`, para `/password/reset`.

### Aviso de senha trocada

Com `mailer`, toda troca de senha (em `/conta`, pela API ou pelo link) manda "Sua senha foi trocada", com um botão para criar outra se não foi a pessoa. O texto
é `messages.changed`, em `mail.ts`. Sem `mailer`, ou se o envio falhar, a senha é trocada do mesmo jeito.

Pela API (SPA, celular): `POST /api/auth/password/forgot` `{ email }`, `/password/reset` `{ token, password }`, `/email/verification` (logado),
`/email/verify` e `/email/undo` `{ token }`. Numa SPA, aponte `pages`, em `mail.ts`, para as rotas do seu `App.tsx`.

**Exigir e-mail confirmado** é decisão de cada página ou ação: `if (!user.isEmailVerified?.()) return { error: 'Confirme seu e-mail.' }`. Num Live
Component, `this.$auth.session?.emailVerified`.

## Regras que o código já cumpre

- O link leva o endereço de `APP_URL`, nunca o `Host` do pedido: quem pede não escolhe para onde a vítima vai.
- O código do link tem 32 bytes aleatórios, vale uma vez e tem prazo (1 hora para a senha, 24 horas para o e-mail). Só o hash dele é guardado,
  junto das sessões. Ele não passa pela fila nem pelo log de produção.
- O link vale enquanto a conta for a do pedido: se a senha ou o e-mail mudar antes, por qualquer caminho, ele deixa de valer. O de desfazer é a exceção: só
  o anula desfazer uma troca anterior à dele.
- Um código de confirmar e-mail não troca senha, nem o contrário.
- A resposta de "esqueci a senha" é a mesma com e sem conta, e a conta só é procurada depois dela.
- Um pedido vale o prazo do link: se o serviço de e-mail volta depois disso, ou se a tarefa é reenviada no dia seguinte, nada é mandado.
- `AUTH_EMAILS_PER_HOUR` (5) mensagens de cada tipo por hora: "esqueci a senha", avisos e troca, por endereço de destino; confirmar o próprio e-mail e pedir
  trocas, por conta. Assim ninguém gasta a confirmação de outra pessoa. Em "esqueci a senha", passada a cota, a tela responde como sempre e nada é enviado, e dez vezes isso em pedidos de um IP. Atrás de um proxy,
  `TRUST_PROXY=true`.
- Quem confirma é o botão, e não a visita: programas de e-mail abrem os links para examiná-los.

## Fechar o cadastro

`AUTH_REGISTRATION=closed`: o formulário some de `/entrar`, e a API responde 403. Quem já tem conta continua entrando.

**Com o cadastro aberto, qualquer visitante descobre se um e-mail tem conta.** Ao se cadastrar com um e-mail em uso, ele lê "Este e-mail já está em uso" (na API,
422). É de propósito: quem se cadastra entra na hora, e não há como fazer isso sem dizer que o e-mail já é de alguém. O que limita é
`AUTH_REGISTRATIONS_PER_HOUR`: dez vezes esse número em perguntas por hora de cada IP. "Esqueci a senha" e o login não contam nada, mas não escondem o que o
cadastro mostra. Se saber quem é cliente já é um problema no seu caso (saúde, relacionamentos, um painel interno), feche o cadastro e crie as contas por outro caminho.

## O primeiro administrador

Com banco (`--db sqlite` ou `--db postgres`):

```bash
bun run cli make:admin ana@meusite.com
```

- **Não há conta com esse e-mail:** pergunta nome e senha e cria, mesmo com o cadastro fechado.
- **Há, com o e-mail confirmado:** mostra nome, e-mail e data de criação e pede confirmação. Num script, sem terminal, use `--yes`.
- **Há, com o e-mail não confirmado:** pede uma senha nova. Com o cadastro aberto, um estranho pode ter criado a conta com o seu e-mail, e a senha dele
  daria a ele o papel. Sem terminal o comando recusa, mesmo com `--yes`.

O papel vale em
`static auth = { roles: ['admin'] }` dos Live Components e em `user.getRoles?.()`; um servidor ligado o vê em até um minuto.

### No contêiner

Ele não tem a linha de comando. Ponha as duas variáveis no ambiente e reinicie:

```bash
AUTH_ADMIN_EMAIL=ana@meusite.com
AUTH_ADMIN_PASSWORD=uma-senha-so-para-entrar
```

- **Não há conta com esse e-mail:** ela é criada, já confirmada, com essa senha.
- **Há, sem o e-mail confirmado:** a senha passa a ser essa, e a de quem a criou deixa de valer.
- **Há, confirmada:** ganha o papel e continua com a senha que tinha.

O log diz quando deu certo. Entre, troque a senha no site e **tire as duas do ambiente**: com `AUTH_ADMIN_EMAIL` ali, tirar o papel dessa conta só vale até o
próximo reinício. Um erro (senha curta, banco fora do ar) sai no log, e o site liga do mesmo jeito. Com Postgres, também dá para rodar o `make:admin` na sua
máquina com o `DATABASE_URL` de produção.

## Com outro banco

O `provider` de contas precisa de um método a mais, `updateAccount(user, { password, email, emailVerified, role })`, e a conta, de
`isEmailVerified()`. Os dois estão em `app/server/auth/contracts.ts`; parta de `app/server/db/accounts.ts`. O que não pode faltar:

- a gravação só acontece se a senha e o e-mail ainda são os de `user` (`WHERE id = ? AND password = ? AND email = ?`), e devolve `false` se não;
- e-mail de outra conta vira `AuthValidationError`, conferido pelo índice único;
- o arquivo exporta `userProvider()`, que o `make:admin` usa.

O `sessionStore` não muda: o `delete` precisa dizer se foi ele que apagou, porque é isso que faz o link valer uma vez.

## O que não vem

Entrar com Google e GitHub tem [guia próprio](./social-login.md), sobre estas mesmas contas.

Dois fatores, passkeys, organizações e SSO. Para isso, use uma biblioteca de contas, como o [Better Auth](https://better-auth.com), no lugar destas.
