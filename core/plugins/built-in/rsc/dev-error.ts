/**
 * Tela de erro do desenvolvimento, para quando nem a página de erro do app pôde ser montada
 * (ex.: erro de sintaxe). Volta sozinha quando o arquivo é corrigido.
 */
import { stripVTControlCharacters } from 'util'

const escapeHtml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;')

export function devErrorPage(error: unknown): Response {
  const detail = error instanceof Error ? error.stack || error.message : String(error)
  // O Vite colore a mensagem para o terminal.
  const text = stripVTControlCharacters(
    error instanceof Error && !detail.includes(error.message) ? `${error.message}\n${detail}` : detail,
  )
  return new Response(
    `<!DOCTYPE html>
<html lang="pt-BR">
<head><meta charset="utf-8"><title>Erro ao montar a página</title></head>
<body style="margin:0;padding:2rem;background:#111;color:#eee;font-family:system-ui">
<h1 style="font-size:1.25rem">Erro ao montar a página</h1>
<pre style="white-space:pre-wrap;color:#fca5a5">${escapeHtml(text)}</pre>
<p style="color:#999">Só aparece em desenvolvimento. Salve a correção e a página volta sozinha.</p>
<script type="module">
import { createHotContext } from '/@vite/client'
createHotContext('/rsc-dev-error').on('rsc:update', () => location.reload())
</script>
</body>
</html>`,
    { status: 500, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } },
  )
}
