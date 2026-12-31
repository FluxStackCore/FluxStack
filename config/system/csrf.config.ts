/**
 * Cookie do token CSRF. As mesmas variáveis valem para o plugin @fluxstack/plugin-csrf-protection,
 * que confere os pedidos.
 */

import { defineConfig, config } from '../../core/config/define'

export const csrfConfig = defineConfig({
  enabled: config.boolean('CSRF_ENABLED', true),
  cookieName: config.string('CSRF_COOKIE_NAME', 'XSRF-TOKEN'),
  headerName: config.string('CSRF_HEADER_NAME', 'X-CSRF-Token'),
  sameSite: config.enum('CSRF_SAME_SITE', ['strict', 'lax', 'none'] as const, 'strict'),
  path: config.string('CSRF_PATH', '/'),
  // Sem valor: Secure quando a visita vem por HTTPS (ver core/utils/csrf-cookie.ts).
  secure: config.boolean('CSRF_SECURE'),
})

export type CsrfConfig = typeof csrfConfig

export default csrfConfig
