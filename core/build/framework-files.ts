/**
 * Os arquivos de tela do framework (core/client/framework), vistos pelo Vite. Num projeto eles estão em
 * `node_modules/fluxstack`, e para o que vem de lá o Vite e o plugin do RSC têm outras regras.
 */
import { globSync, readFileSync, realpathSync } from 'fs'
import { join, relative, resolve } from 'path'
import type { Plugin } from 'vite'
import type { RscPluginOptions } from '@vitejs/plugin-rsc'
import { actionKeyExpression } from '../plugins/built-in/rsc/action-key'
import { hasDirective } from './boundary-plugin'

const posix = (path: string) => path.replace(/\\/g, '/')

/** As pastas do framework e das telas dele. O Vite dá a cada arquivo o caminho verdadeiro. */
const FRAMEWORK = posix(realpathSync(join(import.meta.dirname, '..')))
const SCREENS = `${FRAMEWORK}/client/framework/`

/** Um arquivo com comentários e uma linha `export * from '@core/...'`, como os de app/client/src/framework. */
const ONLY_POINTS = /^(?:\/\/.*\s+)*export \* from '@core\/[^']+'\s*$/

/** `@core/utils/href` → o arquivo, sem a extensão. `undefined`: não é um import do framework. */
export function frameworkFile(source: string): string | undefined {
  const [, path] = /^(?:@core|@\/core|fluxstack)\/(.+)$/.exec(source) ?? []
  return path && `${FRAMEWORK}/${path}`
}

/** As opções do `@vitejs/plugin-rsc`, para o vite.config.ts. */
export function rscOptions(): RscPluginOptions {
  return {
    // Quem chama o handler é o Elysia (core/plugins/built-in/rsc).
    serverHandler: false,
    // Um arquivo por client component, para cada página baixar só os seus. Os do framework estão em todas,
    // menos o do Live: ele traz o cliente da conexão.
    clientChunks: ({ id, normalizedId }) => {
      const file = posix(id)
      return file.startsWith(SCREENS) && !file.startsWith(`${SCREENS}Live`) ? 'framework' : normalizedId
    },
    // Cifra o que uma Server Action captura de um server component.
    defineEncryptionKey: actionKeyExpression(),
    // Caminho absoluto: no `vite build`, um relativo partiria da pasta do comando.
    entries: {
      rsc: `${SCREENS}entry.rsc.tsx`,
      ssr: `${SCREENS}entry.ssr.tsx`,
      client: `${SCREENS}entry.browser.tsx`,
    },
  }
}

/** O que o Vite lê ao ligar, para montar as bibliotecas do navegador antes da primeira visita. */
function screenEntries(viteRoot: string): string[] {
  return globSync('*.{ts,tsx}', { cwd: SCREENS })
    .filter((file) => file === 'entry.browser.tsx' || hasDirective(readFileSync(SCREENS + file, 'utf8'), 'client'))
    .map((file) => posix(relative(viteRoot, SCREENS + file)))
}

/**
 * - Um import do framework (`@core/...`) vira o caminho do arquivo antes de o plugin do RSC vê-lo. Pelo nome, ele trataria
 *   como de um pacote a mesma tela que o framework importa por caminho relativo, e cada forma seria um módulo.
 * - No dev, o framework não é montado como biblioteca: cada arquivo vai como é, e há um só de cada.
 */
export function frameworkFilesPlugin(rscEnabled: boolean): Plugin {
  return {
    name: 'fluxstack:framework-files',
    enforce: 'pre',
    config: ({ root = '.' }) => ({
      // Um monorepo pode ter o pacote numa node_modules fora da pasta do projeto.
      server: { fs: { allow: [FRAMEWORK] } },
      optimizeDeps: {
        entries: rscEnabled ? screenEntries(resolve(root)) : ['index.html'],
        exclude: ['fluxstack'],
      },
    }),
    resolveId: {
      order: 'pre',
      handler(source, importer, options) {
        const file = frameworkFile(source)
        return file ? this.resolve(file, importer, { ...options, skipSelf: true }) : null
      },
    },
    // Os arquivos do projeto que só apontam para o framework: sem isto, cada um virava mais um pedido, de 30 bytes.
    transform: (code) => (ONLY_POINTS.test(code) ? { code, map: null, moduleSideEffects: false } : null),
  }
}
