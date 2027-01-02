/** As recusas de uma Server Action: a tela as mostra como estão, no idioma da página de onde veio o envio. */
import { appConfig } from '../../../config/system/index'
import { ownLanguage, type OwnLanguage } from '../../../utils/own-language'
import { splitLanguage } from '../../../utils/page-language'

const pt = {
  otherSite: 'Envio recusado: ele não veio deste site.',
  format: 'Formato de envio não aceito.',
  tooLarge: 'O envio passou do tamanho permitido. Escolha um arquivo menor.',
  serverError: 'Erro interno do servidor',
  starting: 'Servidor iniciando. Tente de novo.',
  outdated: 'Esta página está desatualizada. Recarregue e tente de novo.',
  unreadable: 'Não foi possível ler os dados enviados.',
  failed: 'Não foi possível concluir a ação.',
  notFound: 'Não encontrado',
}

const en: typeof pt = {
  otherSite: 'Refused: it was not sent from this site.',
  format: 'This format is not accepted.',
  tooLarge: 'What was sent is larger than allowed. Choose a smaller file.',
  serverError: 'Internal server error',
  starting: 'The server is starting. Try again.',
  outdated: 'This page is out of date. Reload it and try again.',
  unreadable: 'The data sent could not be read.',
  failed: 'The action could not be completed.',
  notFound: 'Not found',
}

const TEXTS: Record<OwnLanguage, typeof pt> = { pt, en }

export const actionTexts = (request: Request) =>
  TEXTS[ownLanguage(splitLanguage(new URL(request.url).pathname).lang ?? appConfig.lang)]
