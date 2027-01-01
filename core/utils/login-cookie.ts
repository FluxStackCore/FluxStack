/**
 * Cookie que o JavaScript da página lê para saber que o login mudou: outro valor a cada entrada, apagado ao sair.
 * Não prova nada e o servidor nunca o lê. A sessão fica em outro, httpOnly.
 */
export const LOGIN_COOKIE = 'fluxstack_login'
