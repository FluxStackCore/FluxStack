import { isLiveError } from '@fluxstack/live-client'

/**
 * O `@fluxstack/live` escreve os erros dele em inglês. Para a tela, use a frase daqui, escolhida pelo código.
 * O texto de um erro seu (`throw new Error('Sala cheia')` numa action, ou um `LiveError` com código próprio) é mantido.
 */
const TEXTS: Record<string, string> = {
  AUTH_DENIED: 'Você não tem acesso a isto. Entre com uma conta que tenha permissão.',
  ACTION_NOT_CALLABLE: 'Esta ação não existe ou não pode ser chamada.',
  ACTION_CANCELLED: 'O servidor cancelou a ação.',
  INVALID_PAYLOAD: 'Os dados enviados não são válidos.',
  RATE_LIMITED: 'Muitas ações em pouco tempo. Espere um instante e tente de novo.',
  COMPONENT_NOT_FOUND: 'Esta parte da página não existe mais no servidor. Recarregue a página.',
  REHYDRATION_REQUIRED: 'O servidor reiniciou. Recarregue a página.',
  INVALID_STATE: 'O estado desta parte da página não vale mais. Recarregue a página.',
  PROPERTY_REJECTED: 'O servidor não aceitou a mudança neste campo.',
  ROOM_DENIED: 'Você não tem acesso a esta sala.',
  UPLOAD_DENIED: 'O servidor não aceitou o arquivo.',
  INVALID_MESSAGE: 'O servidor não entendeu o pedido.',
  OWNERSHIP_LOST: 'Esta parte da página passou para outro servidor. Recarregue a página.',
  INTERNAL: 'Aconteceu um erro no servidor. Tente de novo.',
  NOT_CONNECTED: 'Sem conexão com o servidor. Tente de novo em instantes.',
  NOT_MOUNTED: 'Esta parte da página ainda está carregando. Tente de novo em instantes.',
  CONNECTION_LOST: 'A conexão com o servidor caiu. Tente de novo.',
  TIMEOUT: 'O servidor demorou para responder. Tente de novo.',
}

const UNKNOWN = 'Algo deu errado. Tente de novo.'

/** A frase para `$errorCode` e `$error` de um Live Component. */
export function liveErrorText(code: string | null | undefined, message?: string | null): string {
  return (code && TEXTS[code]) || message || UNKNOWN
}

/** A frase para o erro de uma action: `catch (error) { alert(liveErrorOf(error)) }`. */
export function liveErrorOf(error: unknown): string {
  if (isLiveError(error)) return liveErrorText(error.code, error.message)
  return (error instanceof Error && error.message) || UNKNOWN
}
