/**
 * FluxStack internal Vite plugins.
 *
 * Returns all framework-level Vite plugins that should be registered
 * automatically. Consumers just call `fluxstackVitePlugins()` in their
 * vite.config.ts — no need to know about individual internal plugins.
 */

import type { Plugin, PluginOption } from 'vite'
import { dirname, relative, resolve } from 'path'
import tsconfigPaths from 'vite-tsconfig-paths'
import { liveStripPlugin } from '@fluxstack/live/build'
import { env } from '@fluxstack/config'
import { saveHashedList } from '../server/http/assets'

const isDevelopment = env.get('NODE_ENV', 'development') === 'development'

/**
 * FLUXSTACK_PAGES_DIR: usa outra pasta de páginas (terminada em `pages`) no lugar
 * de app/client/src/pages. Os testes sobem o app real com tests/fixtures/pages.
 */
function pagesDirPlugin(dir: string): Plugin {
  return {
    name: 'fluxstack:pages-dir',
    enforce: 'pre',
    transform(code, id) {
      const file = id.split('?')[0] ?? id
      if (!file.endsWith('/framework/routes.ts')) return null
      const from = relative(dirname(file), resolve(dir)).replace(/\\/g, '/')
      return { code: code.replace("'../pages/**", `'${from}/**`), map: null }
    },
  }
}

/** Anota os arquivos que o navegador pode guardar por um ano (ver core/server/http/assets.ts). */
function hashedListPlugin(): Plugin {
  return {
    name: 'fluxstack:hashed-list',
    apply: 'build',
    // SPA e SSR: o que vai para o navegador sai sempre do ambiente `client`.
    applyToEnvironment: (environment) => environment.name === 'client',
    writeBundle({ dir }, bundle) {
      if (dir) saveHashedList(dir, Object.keys(bundle))
    },
  }
}

export function fluxstackVitePlugins(): PluginOption[] {
  const pagesDir = env.get('FLUXSTACK_PAGES_DIR', '')
  return [
    pagesDir !== '' && pagesDirPlugin(pagesDir),
    liveStripPlugin({ verbose: false }),
    hashedListPlugin(),
    tsconfigPaths({
      projects: [resolve(import.meta.dirname, '..', '..', 'tsconfig.json')],
    }),
    // Only run type checker in development (saves ~5+ minutes in Docker builds).
    // Import dinâmico: o servidor empacota este arquivo, e o checker importa
    // linters opcionais (stylelint, biome...) que não estão instalados.
    isDevelopment &&
      import('vite-plugin-checker').then(({ default: checker }) =>
        checker({
          typescript: true,
          overlay: true,
        }),
      ),
  ]
}
