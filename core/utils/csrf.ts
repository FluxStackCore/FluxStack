/** Nome padrão do cookie do token CSRF, para o navegador. No servidor: ./csrf-cookie.ts. */
export const CSRF_COOKIE = 'XSRF-TOKEN'

/** O token veio num cookie junto com o HTML. Só no navegador. */
export const readCsrfToken = (): string | undefined =>
  document.cookie
    .split('; ')
    .find((cookie) => cookie.startsWith(`${CSRF_COOKIE}=`))
    ?.slice(CSRF_COOKIE.length + 1)
