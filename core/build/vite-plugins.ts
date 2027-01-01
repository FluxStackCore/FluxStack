/**
 * FluxStack internal Vite plugins.
 *
 * Returns all framework-level Vite plugins that should be registered
 * automatically. Consumers just call `fluxstackVitePlugins(import.meta.dirname)`
 * in their vite.config.ts — no need to know about individual internal plugins.
 */

import type { Plugin, PluginOption } from 'vite'
import { existsSync, readFileSync, realpathSync } from 'fs'
import { basename, dirname, parse, relative, resolve } from 'path'
import tsconfigPaths from 'vite-tsconfig-paths'
import { liveStripPlugin } from '@fluxstack/live/build'
import { env } from '@fluxstack/config'
import { boundaryPlugin, hasDirective } from './boundary-plugin'
import { checkExportsPlugin } from '../dev/check-exports'
import { clientPackagesPlugin } from '../dev/client-packages'
import { lightIconsPlugin } from '../dev/light-icons'
import { viteListenPlugin } from '../dev/vite-listen'
import { devErrorsPlugin } from '../dev/vite-plugin'
import { frameworkFilesPlugin } from './framework-files'
import { imagePlugin } from './image-plugin'
import { saveHashedList } from '../server/http/assets'
import { projectRoot } from '../utils/project'

/**
 * Para se a pasta do projeto estiver errada. Com ela errada a fronteira não reconhece nenhum arquivo, e o código do
 * servidor iria para o navegador sem aviso. A certa é a primeira com app/client, a partir da raiz do Vite para cima.
 */
function rightProjectPlugin(root: string): Plugin {
  return {
    name: 'fluxstack:right-project',
    enforce: 'pre',
    config(config) {
      let found = realpathSync(resolve(config.root ?? '.'))
      while (!existsSync(resolve(found, 'app/client')) && dirname(found) !== found) found = dirname(found)
      // `relative`, e não `===`: no Windows a mesma pasta pode vir com maiúsculas diferentes.
      if (relative(root, found) === '') return
      throw new Error(
        `O Vite montaria o projeto com a pasta errada: ${root}\n` +
          'O que fazer: no vite.config.ts, na raiz do projeto, chame fluxstackVitePlugins(import.meta.dirname), ou ' +
          'rode o Vite na pasta do projeto.',
      )
    },
  }
}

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
        .replace("'/src/pages/**", `'${from}/**`)
        .replace("'/src/messages/", `'${from.replace(/pages$/, 'messages')}/`)
      return { code: replaced, map: null }
    },
  }
}

/**
 * Dá a cada página do servidor um `PageStyles` com o CSS dela, que `core/client/framework/routes.ts` desenha junto. O plugin de RSC faz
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

/**
 * O build monta cada web worker à parte, com uma lista própria de plugins. Sem estes, o código do servidor importado
 * por um worker ia para o navegador. A lista que o vite.config.ts do projeto tiver continua valendo.
 */
function workerPlugin(root: string): Plugin {
  return {
    name: 'fluxstack:worker',
    config: () => ({ worker: { plugins: () => [boundaryPlugin(root), liveStripPlugin({ verbose: false })] } }),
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

/**
 * `projectDir`: a pasta do projeto, que é a do vite.config.ts. Sem ela, como nos projetos de antes da 1.27, vale a pasta
 * em que o comando roda. A deste arquivo não serve: o framework pode estar em node_modules.
 */
export function fluxstackVitePlugins(projectDir?: string): PluginOption[] {
  const root = projectRoot(projectDir)
  const pagesDir = env.get('FLUXSTACK_PAGES_DIR', '')
  return [
    rightProjectPlugin(root),
    frameworkFilesPlugin(env.get('RSC_ENABLED', 'true') !== 'false'),
    pagesDir !== '' && pagesDirPlugin(pagesDir),
    pageStylesPlugin(),
    pageFilesPlugin(),
    devErrorsPlugin(),
    viteListenPlugin(),
    checkExportsPlugin(root),
    lightIconsPlugin(root),
    clientPackagesPlugin(root),
    // Antes do liveStripPlugin: aqui os Live Components já chegam como stub.
    boundaryPlugin(root),
    imagePlugin(root),
    liveStripPlugin({ verbose: false }),
    workerPlugin(root),
    hashedListPlugin(),
    tsconfigPaths({
      projects: [resolve(root, 'tsconfig.json')],
    }),
  ]
}
