// O que o framework diz a quem visita o site: telas de erro e avisos do navegador. As recusas de uma Server Action ficam
// em core/plugins/built-in/rsc/action-texts.ts, para não irem ao navegador.
import { ownLanguage, type OwnLanguage } from '../../utils/own-language'

const pt = {
  failed: 'Algo deu errado',
  code: 'Código',
  retry: 'Tentar de novo',
  /** Em produção, no lugar da mensagem de um erro do servidor. */
  notBuilt: 'Não foi possível montar esta página.',
  missing: 'Esta página não existe.',
  home: 'Voltar ao início',
  offline: 'Sem conexão: a página não foi atualizada.',
  updated: 'O site foi atualizado. Recarregue para ver a página nova.',
  reload: 'Recarregar',
  noAnswer: 'Não deu para confirmar o envio: o servidor não respondeu. Confira sua conexão.',
  noAnswerBig: 'Não deu para confirmar o envio: o arquivo pode ser grande demais, ou a conexão caiu.',
  sendAgain: 'Enviar de novo',
  understood: 'Entendi',
  notSent: 'O site foi atualizado e o envio não foi feito. Copie o que escreveu e recarregue a página.',
  actionFailed: 'Não foi possível concluir a ação',
}

const en: typeof pt = {
  failed: 'Something went wrong',
  code: 'Code',
  retry: 'Try again',
  notBuilt: 'This page could not be built.',
  missing: 'This page does not exist.',
  home: 'Back to the home page',
  offline: 'No connection: the page was not updated.',
  updated: 'The site was updated. Reload to see the new page.',
  reload: 'Reload',
  noAnswer: 'Could not confirm that it was sent: the server did not answer. Check your connection.',
  noAnswerBig: 'Could not confirm that it was sent: the file may be too large, or the connection dropped.',
  sendAgain: 'Send again',
  understood: 'OK',
  notSent: 'The site was updated and nothing was sent. Copy what you wrote and reload the page.',
  actionFailed: 'The action could not be completed',
}

const TEXTS: Record<OwnLanguage, typeof pt> = { pt, en }

export const textsIn = (lang: string | undefined) => TEXTS[ownLanguage(lang)]

/** No navegador: no idioma da página que está na tela. */
export const pageTexts = () => textsIn(document.documentElement.lang)
