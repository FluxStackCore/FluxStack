/** A tela de `/swagger`: a Swagger UI do pacote instalado, sem CDN. Nada vai como `<script>` com código no HTML. */
import { copyFileSync, existsSync, mkdirSync } from 'fs'
import { dirname, join } from 'path'
import { compressFiles, createAssetServer, type AssetServer } from '../../../server/http/assets'
import { clientCode } from './document'

const FILES = ['swagger-ui-bundle.js', 'swagger-ui.css'] as const
const FOLDER = 'swagger-ui'

/** A pasta do pacote, ou null num projeto que ainda não o instalou. */
function packageDir(): string | null {
  try {
    return dirname(Bun.resolveSync('swagger-ui-dist/package.json', import.meta.dirname))
  } catch {
    return null
  }
}

/** Usado no build: a imagem leva só os dois arquivos da tela, e não o pacote, de 13 MB. */
export async function copyScreen(outDir: string): Promise<void> {
  const source = packageDir()
  if (!source) return
  const target = join(outDir, FOLDER)
  mkdirSync(target, { recursive: true })
  for (const file of FILES) copyFileSync(join(source, file), join(target, file))
  // É refeito a cada build e só quem programa abre esta tela: a compressão máxima levava segundos (#175).
  await compressFiles(target, 9)
}

/** Serve os dois arquivos. No servidor pronto, os que o build pôs ao lado dele; sem build, os do pacote. */
export function screenFiles(): { names: readonly string[]; serve: AssetServer } {
  let server: AssetServer | undefined
  return {
    names: FILES,
    serve: (request, pathname) => {
      const built = join(import.meta.dirname, FOLDER)
      const dir = existsSync(built) ? built : packageDir()
      if (dir) server ??= createAssetServer(dir)
      return (
        server?.(request, pathname) ??
        new Response('Falta o pacote da tela do Swagger: bun add swagger-ui-dist', { status: 404 })
      )
    },
  }
}

const escapeHtml = (text: string) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;')

export const screenHtml = (title: string, path: string): string => `<!doctype html>
<html lang="pt-BR">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${escapeHtml(title)}</title>
    <link rel="stylesheet" href="${path}/swagger-ui.css" />
    <script src="${path}/start.js"></script>
  </head>
  <body style="margin: 0">
    <div id="swagger-ui"></div>
    <script src="${path}/swagger-ui-bundle.js"></script>
  </body>
</html>
`

/** Roda antes da Swagger UI, para ela já usar o `fetch` com o token CSRF, e a abre quando a página termina de carregar. */
export function screenStart(options: object, cookieName: string, pluginCodes: string[]): string {
  // `validatorUrl`: sem isto, a tela mandaria o endereço do site a um serviço de fora.
  const all = { ...options, dom_id: '#swagger-ui', deepLinking: true, validatorUrl: null }
  return `${clientCode(cookieName, pluginCodes)}
if (matchMedia('(prefers-color-scheme: dark)').matches) document.documentElement.classList.add('dark-mode')
addEventListener('load', () => SwaggerUIBundle(${JSON.stringify(all)}))
`
}
