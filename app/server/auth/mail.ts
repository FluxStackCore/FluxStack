/**
 * Os e-mails das contas: por onde saem, o que dizem e a página que cada um abre. Este arquivo é seu.
 *
 * Em desenvolvimento, sem `mailer`, o link aparece no terminal. Em produção são precisos o `mailer` e o APP_URL:
 *
 *   // null sem a chave, que vem de um arquivo seu em config/: o build e os testes também leem este arquivo
 *   export const mailer: Mailer | null = mailConfig.key ? async ({ to, subject, text, html }) => { ... } : null
 *
 * Guia, com Resend e SMTP prontos: https://github.com/FluxStackCore/FluxStack/blob/main/LLMD/resources/account-emails.md
 */
import { appConfig } from '@config/system/app.config'
import type { Mailer, MailMessage } from './contracts'

export const mailer: Mailer | null = null

export const pages = {
  /** Recebem `?token=...` e chamam `resetPassword(token, senha)`, `verifyEmail(token)` e `undoEmailChange(token)`. */
  reset: '/entrar/nova-senha',
  verify: '/entrar/confirmar-email',
  undo: '/entrar/desfazer-email',
  /** Onde se pede o link para trocar a senha. */
  forgot: '/entrar/esqueci',
}

/** Nada aqui vem de quem pediu: o nome da conta, por exemplo, levaria o texto de um estranho a qualquer endereço. */
export const messages: Record<
  'reset' | 'verify' | 'undo' | 'moved' | 'changed',
  (link: string) => Omit<MailMessage, 'to'>
> = {
  reset: (link) =>
    message(link, {
      subject: `Troque sua senha em ${appConfig.name}`,
      intro: `Recebemos um pedido para trocar a senha da sua conta em ${appConfig.name}.`,
      button: 'Criar senha nova',
      note: 'O link vale por 1 hora e só funciona uma vez. Se não foi você, ignore esta mensagem: a senha continua a mesma.',
    }),
  verify: (link) =>
    message(link, {
      subject: `Confirme seu e-mail em ${appConfig.name}`,
      intro: `Falta confirmar que este é o e-mail da sua conta em ${appConfig.name}.`,
      button: 'Confirmar e-mail',
      note: 'O link vale por 24 horas e só funciona uma vez. Se não foi você, ignore esta mensagem.',
    }),
  /** Vai para o endereço antigo depois que o e-mail da conta mudou, se ele estava confirmado. */
  undo: (link) =>
    message(link, {
      subject: `O e-mail da sua conta em ${appConfig.name} foi trocado`,
      intro: `Sua conta em ${appConfig.name} usava este endereço e passou a usar outro.`,
      button: 'Não fui eu, desfazer',
      note: 'Se foi você, não precisa fazer nada. Se não foi, o botão volta o e-mail, tira da conta quem estiver nela e leva você a criar uma senha nova. Ele vale por 7 dias.',
    }),
  /**
   * O mesmo aviso, para um endereço antigo que nunca foi confirmado. Sem link: pode ser de um desconhecido, de quando a
   * pessoa errou o e-mail no cadastro, e ele não pode ganhar a conta. `newEmail` vem mascarado: `n***@e***.com`.
   */
  moved: (newEmail) =>
    message(null, {
      subject: `O e-mail de uma conta em ${appConfig.name} foi trocado`,
      intro: `Uma conta em ${appConfig.name} usava este endereço, que nunca foi confirmado, e passou a usar outro: ${newEmail}.`,
      note: 'Se a conta não é sua, ignore esta mensagem: ela não usa mais o seu e-mail. Se é sua e não foi você, fale com quem cuida do site.',
    }),
  /** Depois que a senha mudou, por qualquer caminho. */
  changed: (link) =>
    message(link, {
      subject: `Sua senha em ${appConfig.name} foi trocada`,
      intro: `A senha da sua conta em ${appConfig.name} acabou de ser trocada, e quem estava nela em outros aparelhos saiu.`,
      button: 'Não fui eu',
      note: 'Se foi você, não precisa fazer nada. Se não foi, use o botão para criar outra senha agora.',
    }),
}

interface Words {
  subject: string
  intro: string
  button?: string
  note: string
}

function message(link: string | null, { subject, intro, button, note }: Words): Omit<MailMessage, 'to'> {
  const paragraph = (text: string, style: string) => `<p style="margin:0 0 24px;${style}">${escapeHtml(text)}</p>`
  const [href, label] = [escapeHtml(link ?? ''), escapeHtml(button ?? '')]
  const linkButton = `<p style="margin:0 0 24px"><a href="${href}" style="display:inline-block;padding:12px 20px;background:#18181b;border-radius:8px;color:#ffffff;font-size:16px;font-weight:bold;text-decoration:none">${label}</a></p>`
  const copyLink = `<p style="margin:0;font-size:12px;line-height:18px;color:#52525b">Se o botão não abrir, copie este endereço:<br><span style="word-break:break-all">${href}</span></p>`
  return {
    subject,
    text: `${[intro, ...(link ? [`${button}: ${link}`] : []), note].join('\n\n')}\n`,
    html: `<!doctype html>
<html lang="pt-BR">
<body style="margin:0;padding:32px 16px;background:#f4f4f5;font-family:Arial,sans-serif;color:#18181b">
<div style="max-width:480px;margin:0 auto;padding:32px;background:#ffffff;border-radius:12px">
<h1 style="margin:0 0 16px;font-size:20px">${escapeHtml(subject)}</h1>
${paragraph(intro, 'font-size:16px;line-height:24px')}
${link ? linkButton : ''}
${paragraph(note, 'font-size:14px;line-height:20px;color:#52525b')}
${link ? copyLink : ''}
</div>
</body>
</html>
`,
  }
}

function escapeHtml(text: string): string {
  return text.replace(/[&<>"]/g, (char) => `&#${char.charCodeAt(0)};`)
}
