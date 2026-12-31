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
})

export type SecurityConfig = typeof securityConfig

export default securityConfig
