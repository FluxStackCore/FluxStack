import { join, resolve } from 'path'
import { isLocalVisitor } from '@core/utils/local-visitor'
import { describeDevError } from './describe'
import { errorPageHtml } from './error-page'
import { devErrorText } from './print'

/** Pergunta se o servidor voltou, e recarrega. O Vite não está no ar para avisar. */
const WAIT = `
setInterval(async () => {
  const response = await fetch(location.href, { method: 'HEAD' }).catch(() => null)
  if (response && !response.headers.has('x-fluxstack-boot-error')) location.reload()
}, 700)`

export const startErrorText = (error: unknown, title: string, root = process.cwd()): string =>
  `\n${devErrorText(describeDevError(error, { title, root }))}\n`

/** O servidor não ligou: diz por quê no terminal e na porta dele. O `bun --watch` religa quando um arquivo muda. */
export async function serveBootError(error: unknown): Promise<void> {
  const root = process.cwd()
  const described = describeDevError(error, { title: 'O servidor não ligou', root })
  console.log(`\n${devErrorText(described)}\n`)

  const port = Number(process.env.PORT)
  if (!port || /^(?:EADDRINUSE|Vite: a porta)/.test(described.message)) return process.exit(1)
  const { outputs } = await Bun.build({ entrypoints: [join(import.meta.dirname, 'overlay.ts')], format: 'iife' })
  const overlay = (await outputs[0]?.text()) ?? ''
  const page = errorPageHtml(described, `<script>${overlay.replace(/<\/script/g, '<\\/script')}${WAIT}</script>`)
  Bun.serve({
    port,
    hostname: process.env.HOST || 'localhost',
    fetch(request, server) {
      const { headers } = request
      const local = isLocalVisitor(
        server.requestIP(request)?.address,
        headers.get('host'),
        headers.get('x-forwarded-for'),
      )
      const { pathname, searchParams } = new URL(request.url)
      if (local && pathname === '/@fluxstack/editor') {
        const [, file, line, column] = /^(.+):(\d+):(\d+)$/.exec(searchParams.get('file') ?? '') ?? []
        // Só os arquivos que a página mostra: qualquer site aberto aqui consegue fazer este pedido.
        if (file && file === described.place?.file) {
          Bun.openInEditor(resolve(root, file), { line: Number(line), column: Number(column) })
        }
        return new Response(null, { status: 204 })
      }
      return new Response(local ? page : 'O servidor não ligou.', {
        status: 500,
        headers: { 'content-type': `text/${local ? 'html' : 'plain'}; charset=utf-8`, 'x-fluxstack-boot-error': '1' },
      })
    },
  })
}
