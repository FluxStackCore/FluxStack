/** O que o dev acrescenta ao Vite. Nada disto entra no build: `apply: 'serve'`. */
import { resolve } from 'path'
import type { Plugin } from 'vite'
import { devTools } from '../utils/dev-tools'

// `import.meta.glob<...>('../pages/**/*.tsx', { eager: true })` de framework/routes.ts, com qualquer pasta
const ALL_PAGES = /import\.meta\.glob(?:<[^(]*>)?\(('[^']*\/\*\*\/\*\.tsx'), \{ eager: true \}\)/

/** Endereço da tela de erro no navegador. */
const OVERLAY_URL = '/@fluxstack/dev'

export function devErrorsPlugin(): Plugin {
  return {
    name: 'fluxstack:dev-errors',
    apply: 'serve',
    enforce: 'pre',
    config: () => ({
      server: {
        // A tela de erro é a do FluxStack, e quem leva o erro do navegador ao terminal também.
        ...(devTools.current && { hmr: { overlay: false }, forwardConsole: false }),
      },
    }),
    // O servidor pede um módulo de cada vez; assim os imports de cada um já vão sendo preparados.
    configEnvironment: (name) => (name === 'client' ? {} : { dev: { preTransformRequests: true } }),
    configureServer(server) {
      // `/__open-in-editor` do Vite tem cara de página, e o FluxStack responderia 404.
      server.middlewares.use((request, _response, next) => {
        request.url = request.url?.replace(/^\/@fluxstack\/editor\?/, '/__open-in-editor?')
        next()
      })
      devTools.current?.connect(server)
    },
    // Modo SPA. À parte do app: com um arquivo dele quebrado, o navegador não executa nenhum dos outros.
    transformIndexHtml: () =>
      devTools.current ? [{ tag: 'script', attrs: { type: 'module', src: OVERLAY_URL }, injectTo: 'head' }] : [],
    resolveId: (id) => (id === OVERLAY_URL ? resolve(import.meta.dirname, 'overlay.ts') : null),
    transform(code, id) {
      if (id.endsWith('/framework/routes.ts') && this.environment.name === 'rsc') {
        const lazy = code.replace(ALL_PAGES, 'await loadPages(import.meta.glob($1))')
        return { code: `import { loadPages } from '@core/dev/load-pages';${lazy}`, map: null }
      }
      const isEntry =
        devTools.current && this.environment.name === 'client' && id.endsWith('/framework/entry.browser.tsx')
      if (!isEntry) return null
      return { code: `import '${OVERLAY_URL}'\n${code}`, map: null }
    },
  }
}
