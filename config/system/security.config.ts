/**
 * Cabeçalhos de segurança de todas as respostas: páginas, API e arquivos (ver `setupSecurityHeaders`, em
 * core/framework/server.ts). Os padrões servem à maioria.
 */

import { defineConfig, config, integerBetween } from '../../core/config/define'

export const securityConfig = defineConfig({
  // Só em produção e em visita por HTTPS: por esse tempo, em segundos, o navegador recusa o endereço sem HTTPS, e não há
  // como voltar atrás para quem já visitou. 0 não envia. Atrás de um proxy, precisa de TRUST_PROXY.
  hstsMaxAge: integerBetween('SECURITY_HSTS_MAX_AGE', 15_552_000, 0),
  // Só em produção. Impede que outro site alcance a janela deste. Com `same-origin`, o login por popup (Google etc.) quebra.
  coop: config.enum(
    'SECURITY_COOP',
    ['same-origin-allow-popups', 'same-origin', 'off'] as const,
    'same-origin-allow-popups',
  ),
  // Quem pode mostrar o site dentro de um <iframe>: DENY, ninguém; SAMEORIGIN, só ele mesmo; off, qualquer um.
  frameOptions: config.enum('SECURITY_FRAME_OPTIONS', ['DENY', 'SAMEORIGIN', 'off'] as const, 'DENY'),
  // Content-Security-Policy das páginas, só em produção. Vazia não envia; `padrao` envia a do guia de publicação, certa
  // para o modo do projeto (core/server/http/csp.ts); outro texto vai como está.
  csp: {
    type: 'string' as const,
    env: 'SECURITY_CSP',
    default: '',
    // O navegador ignora calado uma política que não entende (`true`, `default`): pareceria ligada.
    validate: (value: string) =>
      value === '' ||
      value === 'padrao' ||
      /^[a-z-]+ [\x20-\x7e]+$/.test(value) ||
      "SECURITY_CSP aceita vazio, `padrao` ou uma política em uma linha, como: default-src 'self'",
  },
  // O navegador só anota no console o que a política bloquearia.
  cspReportOnly: config.boolean('SECURITY_CSP_REPORT_ONLY', false),
})

export type SecurityConfig = typeof securityConfig

export default securityConfig
