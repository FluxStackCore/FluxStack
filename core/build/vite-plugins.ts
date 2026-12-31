/**
 * FluxStack internal Vite plugins.
 *
 * Returns all framework-level Vite plugins that should be registered
 * automatically. Consumers just call `fluxstackVitePlugins()` in their
 * vite.config.ts — no need to know about individual internal plugins.
 */

import type { Plugin, PluginOption } from 'vite'
import { existsSync, readFileSync } from 'fs'
import { basename, dirname, parse, relative, resolve } from 'path'
import tsconfigPaths from 'vite-tsconfig-paths'
import { liveStripPlugin } from '@fluxstack/live/build'
import { env } from '@fluxstack/config'
import { boundaryPlugin, hasDirective } from './boundary-plugin'
import { checkExportsPlugin } from '../dev/check-exports'
import { clientPackagesPlugin } from '../dev/client-packages'
import { lightIconsPlugin } from '../dev/light-icons'
import { devErrorsPlugin } from '../dev/vite-plugin'
import { imagePlugin } from './image-plugin'
import { saveHashedList } from '../server/http/assets'
import { projectRoot } from '../utils/project'

/**
 * FLUXSTACK_PAGES_DIR: usa outra pasta de páginas (terminada em `pages`) no lugar
 * de app/client/src/pages, e a messages ao lado dela, se houver. Os testes sobem o app real com tests/fixtures/pages.
 */
function pagesDirPlugin(dir: string): Plugin {
  return {
    name: 'fluxstack:pages-dir',
    enforce: 'pre',
    // Fora de app/client o Vite só vigia os arquivos que já leu, e uma página nova não apareceria.
    configureServer: ({ watcher }) => void watcher.add(resolve(dir)),
    transform(code, id) {
      const file = id.split('?')[0] ?? id
      if (!file.endsWith('/framework/routes.ts')) return null
      const from = relative(dirname(file), resolve(dir)).replace(/\\/g, '/')
      const replaced = code
        .replace("'../pages/**", `'${from}/**`)
        .replace("'../messages/", `'${from.replace(/pages$/, 'messages')}/`)
      return { code: replaced, map: null }
    },
  }
}

/**
 * Dá a cada página do servidor um `PageStyles` com o CSS dela, que `framework/routes.ts` desenha junto. O plugin de RSC faz
 * isso sozinho só para componente com nome num arquivo que importa CSS direto: `export default () => ...` ficava sem.
 */
function pageStylesPlugin(): Plugin {
  return {
    name: 'fluxstack:page-styles',
    enforce: 'pre',
    applyToEnvironment: (environment) => environment.name === 'rsc',
    transform(code, id) {
      if (!/[\\/]pages[\\/][^?]*\.tsx$/.test(id) || hasDirective(code, 'client')) return null
      return { code: `${code}\nexport const PageStyles = () => import.meta.viteRsc.loadCss()\n`, map: null }
    },
  }
}

/** Dev: a aba aberta no endereço de uma página recém-criada (ou apagada) se atualiza. */
function pageFilesPlugin(): Plugin {
  return {
    name: 'fluxstack:page-files',
    apply: 'serve',
    configureServer({ watcher, environments }) {
      const notify = (file: string) => {
        if (!/[\\/]pages[\\/].*\.tsx$/.test(file)) return
        // Um instante para o Vite refazer a lista de páginas.
        setTimeout(() => environments.client.hot.send({ type: 'custom', event: 'rsc:update', data: { file } }), 100)
      }
      watcher.on('add', notify).on('unlink', notify)
      // Importado antes de existir: quem o importa guardou o erro, e só tentaria de novo ao ser salvo.
      watcher.on('add', (added) => {
        const { dir, name } = parse(added)
        const wanted = name === 'index' ? basename(dir) : name
        const imports = new RegExp(
          `(?:from|import)\\s*\\(?\\s*['"][^'"]*/${wanted.replace(/\W/g, '\\$&')}(?:/index)?(?:\\.\\w+)?['"]`,
        )
        const { moduleGraph } = environments.rsc ?? environments.client
        for (const file of moduleGraph.fileToModulesMap.keys()) {
          if (file.includes('/node_modules/') || !/\.[jt]sx?$/.test(file) || !existsSync(file)) continue
          if (imports.test(readFileSync(file, 'utf8'))) watcher.emit('change', file)
        }
      })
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
  // A pasta do projeto, e não a deste arquivo: o framework pode estar em node_modules.
  const root = projectRoot()
  const pagesDir = env.get('FLUXSTACK_PAGES_DIR', '')
  return [
    pagesDir !== '' && pagesDirPlugin(pagesDir),
    pageStylesPlugin(),
    pageFilesPlugin(),
    devErrorsPlugin(),
    checkExportsPlugin(root),
    lightIconsPlugin(root),
    clientPackagesPlugin(root),
    // Antes do liveStripPlugin: aqui os Live Components já chegam como stub.
    boundaryPlugin(root),
    imagePlugin(root),
    liveStripPlugin({ verbose: false }),
    hashedListPlugin(),
    tsconfigPaths({
      projects: [resolve(root, 'tsconfig.json')],
    }),
  ]
}
