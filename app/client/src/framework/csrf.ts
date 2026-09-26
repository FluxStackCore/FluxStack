// CSRF via SSR — o token vai só no cookie XSRF-TOKEN (não no HTML), então o
// HTML é user-agnostic e cacheável. O client lê o token do cookie; se faltar,
// o hook do plugin csrf-protection busca em /api/__csrf.
//
// A implementação mora no CORE (core/utils/csrf.ts), usada também pelo plugin
// RSC. Este arquivo só reexporta para o entry.rsc.
export { CSRF_COOKIE, generateCsrfToken, buildCsrfCookie, hasCsrfCookie } from '@core/utils/csrf'
