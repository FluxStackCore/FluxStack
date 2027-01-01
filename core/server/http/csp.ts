/** A Content-Security-Policy das páginas, em produção (SECURITY_CSP, em core/config/system/security.config.ts). */
import { pluginsConfig, securityConfig } from '../../config/system/index'
import { changeHeaders } from './change-headers'

/** A de `SECURITY_CSP=padrao`: só o próprio site, mais o que o framework usa. */
export function defaultPolicy(pagesOnServer: boolean): string {
  return [
    "default-src 'self'",
    // O conteúdo da página vai em <script> no HTML, que é igual para todos e fica em cache: não há como assinar cada um.
    pagesOnServer ? "script-src 'self' 'unsafe-inline'" : "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    // `blob:` é a prévia de um arquivo escolhido; `data:`, os arquivos pequenos que o Vite põe dentro do CSS.
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    "object-src 'none'",
    "base-uri 'self'",
  ].join('; ')
}

/** O cabeçalho a mandar, ou null se a política está desligada. */
export function pagePolicy(): { name: string; value: string } | null {
  const { csp, cspReportOnly } = securityConfig
  if (!csp) return null
  return {
    name: `Content-Security-Policy${cspReportOnly ? '-Report-Only' : ''}`,
    value: csp === 'padrao' ? defaultPolicy(pluginsConfig.rscEnabled) : csp,
  }
}

/** Põe a política numa página pronta. A que já veio na resposta, da regra do projeto ou da rota, fica. */
export function applyPolicy(response: Response, policy: { name: string; value: string }): Response {
  if (!/^text\/html\b/i.test(response.headers.get('content-type') ?? '')) return response
  if (response.headers.has(policy.name)) return response
  return changeHeaders(response, (headers) => headers.set(policy.name, policy.value))
}
