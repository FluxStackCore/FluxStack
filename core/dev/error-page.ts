import type { DevError } from './types'
import { placeText } from './print'

const escapeHtml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;')

/** Página inteira para quando nem a do app pôde ser montada. O `script` desenha a tela de erro por cima do texto. */
export function errorPageHtml(error: DevError, script: string): string {
  const { title, message, place, hint } = error
  const text = [`${title}: ${message}`, place && placeText(place), hint && `O que fazer: ${hint}`].filter(Boolean)
  return `<!DOCTYPE html>
<html lang="pt-BR">
<head><meta charset="utf-8"><title>${escapeHtml(title)}</title></head>
<body style="margin:0;padding:2rem;background:#0e0f13;color:#eee;font-family:system-ui">
<pre style="white-space:pre-wrap">${escapeHtml(text.join('\n\n'))}</pre>
<script type="application/json" id="fluxstack-dev-error">${JSON.stringify(error).replace(/</g, '\\u003c')}</script>
${script}
</body>
</html>`
}
