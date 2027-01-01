/**
 * Dev: uma cópia só de cada biblioteca de tela no navegador, e pronta antes da primeira visita.
 *
 * Usada na página e numa tela client, uma biblioteca com 'use client' por dentro (MUI, Mantine, TanStack Query)
 * chegava duas vezes: a tela a recebia do pacote que o Vite monta; a página, arquivo por arquivo de node_modules. Dois
 * contextos do React: "No QueryClient set", "MantineProvider was not found". Aqui o arquivo que a página usa é buscado
 * pelo nome público (`Button` de `@mantine/core`), no mesmo pacote montado que a tela usa.
 *
 * `optimizeDeps.exclude`, o conselho do Vite, também deixa uma cópia só, mas com um pedido por arquivo: 947 no Mantine.
 */
import { closeSync, existsSync, globSync, openSync, readdirSync, readFileSync, readSync } from 'fs'
import { createRequire } from 'module'
import { join, relative } from 'path'
import type { DevEnvironment, Plugin, RunnableDevEnvironment } from 'vite'
import { hasDirective } from '../build/boundary-plugin'
import { frameworkFile } from '../build/framework-files'
import { frameworkPath } from '../utils/framework-path'

/** Como o @vitejs/plugin-rsc chama, no navegador, um arquivo 'use client' de dentro de um pacote. */
const PROXY = 'virtual:vite-rsc/client-in-server-package-proxy/'
/** O mesmo arquivo, inteiro, tirado do pacote montado. Um módulo à parte: só entra na montagem quando é pedido. */
const WHOLE = 'virtual:fluxstack/package-file/'
const FROM_PACKAGE =
  /^[ \t]*(?:import|export)\s+(?!type\b)(?:[^'";]*?\sfrom\s*)?['"]((?:@[\w.-]+\/)?[\w-][\w.-]*(?:\/[^'"]*)?)['"]/gm
const NOT_CODE = /\.(?:css|s[ac]ss|less|json|svg|png|jpe?g|webp|gif|woff2?)(?:\?|$)/

/** O arquivo do pacote que um destes módulos representa. */
function fileOf(id: string): string | undefined {
  const prefix = [PROXY, WHOLE].find((name) => id.startsWith(`\0${name}`))
  return prefix && decodeURIComponent(id.slice(prefix.length + 1))
}

const packageOf = (specifier: string) => /^(?:@[^/]+\/)?[^/]+/.exec(specifier)?.[0] ?? specifier

/** Só o começo do arquivo: um pacote pode ter milhares. */
function startsWithUseClient(file: string): boolean {
  const handle = openSync(file, 'r')
  try {
    const head = Buffer.alloc(1024)
    return hasDirective(head.toString('utf8', 0, readSync(handle, head, 0, head.length, 0)), 'client')
  } finally {
    closeSync(handle)
  }
}

function hasUseClient(dir: string): boolean {
  return readdirSync(dir, { withFileTypes: true }).some((entry) => {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) return entry.name !== 'node_modules' && hasUseClient(path)
    return /\.m?js$/.test(entry.name) && startsWithUseClient(path)
  })
}

/** Pacote de telas: usa React e tem 'use client' em algum arquivo. */
function isScreenPackage(name: string, root: string): boolean {
  const paths = createRequire(join(root, 'package.json')).resolve.paths(name) ?? []
  const dir = paths.map((path) => join(path, name)).find((path) => existsSync(join(path, 'package.json')))
  if (!dir) return false
  const { dependencies, peerDependencies } = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as {
    dependencies?: object
    peerDependencies?: object
  }
  return 'react' in { ...dependencies, ...peerDependencies } && hasUseClient(dir)
}

/**
 * O que o Vite monta ao ligar. Descoberta só na visita, uma biblioteca faz a página recarregar, às vezes no meio, com
 * `Invalid hook call`.
 */
export function findScreens(root: string, exclude: string[] = []): { entries: string[]; include: string[] } {
  const source = join(root, 'app', 'client', 'src')
  const entries: string[] = []
  const imported = new Set<string>()
  for (const file of globSync('**/*.{ts,tsx,jsx}', { cwd: source })) {
    const code = readFileSync(join(source, file), 'utf8')
    if (hasDirective(code, 'client')) entries.push(`src/${file.replace(/\\/g, '/')}`)
    // As páginas são do servidor, e o Vite não as lê ao preparar o navegador.
    else if (/\.[jt]sx$/.test(file)) for (const [, name = ''] of code.matchAll(FROM_PACKAGE)) imported.add(name)
  }
  const screens = new Map<string, boolean>(exclude.map((name) => [name, false]))
  const include = [...imported].filter((specifier) => {
    if (NOT_CODE.test(specifier)) return false
    const name = packageOf(specifier)
    if (!screens.has(name)) screens.set(name, !/^react(-dom)?$/.test(name) && isScreenPackage(name, root))
    return screens.get(name)
  })
  // Os nomes de arquivo são lidos como padrão: `[slug].tsx` precisa de escape.
  return { entries: entries.map((file) => file.replace(/[()[\]{}!*?+@]/g, '\\$&')), include }
}

/** `<endereço do arquivo>#<nome>`, que o React põe em cada export de um arquivo 'use client'. */
function referenceOf(exports: object, name: string): string | undefined {
  const value: unknown = Reflect.get(exports, name)
  return typeof value === 'function' && '$$id' in value ? String(value.$$id) : undefined
}

export function clientPackagesPlugin(root: string): Plugin {
  /** Módulo de um pacote importado por um arquivo do projeto, no servidor → como ele foi escrito no import. */
  const specifiers = new Map<string, string>()
  const base = root.replace(/\\/g, '/')
  /** As telas do framework vão como são: ele fica fora da montagem (core/build/framework-files.ts). */
  const isFramework = (file: string) => frameworkPath(relative(root, file).replace(/\\/g, '/')) !== undefined
  let client: DevEnvironment | undefined
  let rsc: RunnableDevEnvironment | undefined

  /** O código que dá ao navegador os exports de `file`, tirados do pacote montado. */
  function fromBundle(file: string): string | null {
    const evaluated = rsc?.runner.evaluatedModules
    const own = [...(evaluated?.getModulesByFile(file) ?? [])].find(({ exports }) => exports)?.exports as object
    if (!evaluated || !own) return null
    const missing = new Map(Object.keys(own).map((name) => [referenceOf(own, name), name]))
    missing.delete(undefined)
    const lines: string[] = []
    for (const [id, specifier] of specifiers) {
      const exports = evaluated.getModuleById(id)?.exports as object | undefined
      for (const name of Object.keys(exports ?? {})) {
        const reference = referenceOf(exports as object, name)
        const wanted = missing.get(reference)
        if (wanted === undefined) continue
        missing.delete(reference)
        lines.push(`export { ${name} as ${wanted} } from ${JSON.stringify(specifier)}`)
      }
    }
    // Uso interno do pacote, sem nome público: vem do próprio arquivo, e a página recarrega ao descobri-lo.
    if (lines.length === 0) return `export { ${[...missing.values()].join(', ')} } from ${JSON.stringify(file)}`
    // Quase sempre uma função que ninguém desenha (`html`, do CssBaseline do MUI): só vem se for mesmo usada.
    if (missing.size > 0) lines.push("import { lazy } from 'react'")
    for (const [i, name] of [...missing.values()].entries()) {
      const all = JSON.stringify(WHOLE + encodeURIComponent(file))
      lines.push(`const lazy${i} = lazy(() => import(${all}).then(({ default: all }) => ({ default: all.${name} })))`)
      lines.push(`export { lazy${i} as ${name} }`)
    }
    return lines.join('\n')
  }

  return {
    name: 'fluxstack:client-packages',
    apply: 'serve',
    enforce: 'pre',
    config: ({ optimizeDeps }) => ({
      optimizeDeps: {
        ...findScreens(root, optimizeDeps?.exclude),
        rolldownOptions: {
          plugins: [
            {
              // A tela importa a Server Action, e atrás dela viria o servidor inteiro.
              name: 'fluxstack:stop-at-actions',
              async resolveId(id, importer) {
                // Para o Vite, `@core/...` em node_modules é uma biblioteca, e o que ela importa ficaria para a visita.
                const framework = frameworkFile(id)
                if (framework) return this.resolve(framework, importer, { skipSelf: true })
                if (!importer || importer.includes('node_modules') || !/^[.@]/.test(id)) return null
                const found = await this.resolve(id, importer, { skipSelf: true })
                if (!found || found.external || !/\.[jt]sx?$/.test(found.id)) return found
                return hasDirective(readFileSync(found.id, 'utf8'), 'server') ? { id: found.id, external: true } : found
              },
            },
          ],
        },
      },
    }),
    configureServer({ environments }) {
      client = environments.client
      if (environments.rsc && 'runner' in environments.rsc) rsc = environments.rsc as RunnableDevEnvironment
    },
    async resolveId(source, importer, options) {
      const environment = this.environment.name
      if (environment === 'client' && source.startsWith(WHOLE)) return `\0${source}`
      if (environment === 'client' && importer && source === fileOf(importer) && !isFramework(source)) {
        const optimizer = client?.depsOptimizer
        return optimizer ? optimizer.getOptimizedDepId(optimizer.registerMissingImport(source, source)) : null
      }
      if (environment !== 'rsc' || !importer || !/^[@\w][^:]*$/.test(source)) return null
      // A partir da raiz: o próprio projeto pode estar dentro de uma node_modules.
      if (importer.replace(/\\/g, '/').replace(base, '').includes('/node_modules/')) return null
      const found = await this.resolve(source, importer, { ...options, skipSelf: true })
      if (found?.id.includes('/node_modules/')) specifiers.set(found.id, source)
      return found
    },
    load(id) {
      const file = this.environment.name === 'client' ? fileOf(id) : undefined
      if (!file || isFramework(file)) return null
      if (id.startsWith(`\0${WHOLE}`)) return `import * as all from ${JSON.stringify(file)}\nexport default all`
      const name = packageOf(file.slice(file.lastIndexOf('/node_modules/') + '/node_modules/'.length))
      return client?.depsOptimizer?.options.exclude?.includes(name) ? null : fromBundle(file)
    },
  }
}
