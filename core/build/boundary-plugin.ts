/**
 * Fronteira entre servidor e navegador: o que o empacotador deixaria passar calado.
 *
 * - Navegador: importar um valor de `app/server/`, `config/` (a do projeto e a do framework) ou de
 *   um módulo do Bun/Node levaria o código junto, com SQL e segredos. Live Components chegam aqui já trocados por um
 *   stub, e um arquivo `'use server'` vira só a chamada da ação. Vale também para o que não é `import`: um web worker e
 *   `new URL('arquivo', import.meta.url)`.
 * - Server component: usar um hook sem `'use client'`.
 */
import { existsSync, readFileSync, realpathSync } from 'fs'
import { isBuiltin } from 'module'
import { dirname, join, relative } from 'path'
import { parseSync, Visitor, type Plugin, type Rollup } from 'vite'
import { frameworkPath } from '../utils/framework-path'

const SCRIPT = /\.[cm]?[jt]sx?$/

/** O arquivo começa com `'use client'` (ou `'use server'`)? Comentários antes da linha não contam. */
export function hasDirective(code: string, name: 'client' | 'server'): boolean {
  const head = /^(?:\s|\/\/.*|\/\*[\s\S]*?\*\/|(['"])use \w+\1;?)*/.exec(code)?.[0] ?? ''
  return new RegExp(`['"]use ${name}['"]`).test(head.replace(/\/\*[\s\S]*?\*\/|\/\/.*/g, ''))
}

/** O que o React só oferece no navegador. */
const CLIENT_ONLY =
  'useState|useReducer|useEffect|useLayoutEffect|useInsertionEffect|useEffectEvent|useRef|useContext|createContext|useActionState|useOptimistic|useTransition|useDeferredValue|useSyncExternalStore|useImperativeHandle|useFormStatus|Component|PureComponent'
const FROM_REACT = /^[ \t]*import\s+(?!type\b)([^'";]+?)\s+from\s*['"](?:react|react-dom)['"]/gm
const FROM_LIVE = /^[ \t]*import\s+(?!type\b)[^'"]+?\s+from\s*['"](?:@\/core\/client|@fluxstack\/live-react)['"]/m

const lineAt = (code: string, index: number) => code.slice(0, index).split('\n').length

/** Primeiro uso de algo que só existe no navegador; null se não há. */
export function findClientOnly(code: string): { name: string; line: number } | null {
  for (const match of code.matchAll(FROM_REACT)) {
    const names = (match[1] ?? '').replace(/\btype\s+\w+/g, '')
    const found = new RegExp(`\\b(?:${CLIENT_ONLY})\\b`).exec(names)
    if (found) return { name: found[0], line: lineAt(code, match.index + match[0].indexOf(found[0])) }
    const namespace = /^(?:\*\s+as\s+)?(\w+)/.exec(names)?.[1]
    const used = namespace && new RegExp(`\\b${namespace}\\.(?:${CLIENT_ONLY})\\b`).exec(code)
    if (used) return { name: used[0], line: lineAt(code, used.index) }
  }
  const live = FROM_LIVE.exec(code)
  return live && { name: 'Live', line: lineAt(code, live.index + live[0].search(/\S/)) }
}

const FILE_URL = /\bnew\s+URL\s*\([\s\S]*?\bimport\.meta\.url\b/

/** Os arquivos de `new URL('arquivo', import.meta.url)`: o Vite põe o conteúdo deles no site, sem passar pelo `load`. */
function fileUrls(file: string, code: string): { url: string; line: number }[] {
  if (!FILE_URL.test(code)) return []
  const found: { url: string; line: number }[] = []
  new Visitor({
    NewExpression({ callee, arguments: [target, base], start }) {
      if (callee.type !== 'Identifier' || callee.name !== 'URL' || !target || !base) return
      if (code.slice(base.start, base.end) !== 'import.meta.url') return
      // Com `${...}` o Vite faz dele um import.meta.glob, que passa pelo `load`.
      const url =
        target.type === 'Literal'
          ? target.value
          : target.type === 'TemplateLiteral' && target.expressions.length === 0
            ? target.quasis[0]?.value.cooked
            : null
      if (typeof url === 'string') found.push({ url, line: lineAt(code, start) })
    },
  }).visit(parseSync(file, code).program)
  return found
}

export function boundaryPlugin(projectDir: string): Plugin {
  const root = realpathSync.native(projectDir)
  /** Por ambiente: o que cada arquivo nosso importa, como está escrito. */
  const imports = new Map<string, Map<string, Set<string>>>()
  let hasActions = false
  let viteRoot = root

  const realPaths = new Map<string, string>()
  /** Como está no disco: o Windows abre `SERVER/artigos` e `server/artigos`, e o Vite passa o que o import escreveu. */
  function realPath(file: string): string {
    const known = realPaths.get(file)
    if (known !== undefined) return known
    if (!existsSync(file)) return file
    const real = realpathSync.native(file)
    realPaths.set(file, real)
    return real
  }

  const pathOf = (id: string) => relative(root, realPath(id.split('?')[0] ?? id)).replace(/\\/g, '/')
  const isOurs = (path: string) =>
    frameworkPath(path) !== undefined || !/^(?:\.\.|\/|\0|[^/]*:)|node_modules\//.test(path)

  /** Quem importou cada arquivo. Só no erro: achar o arquivo de cada import de todo o site custa caro no build. */
  async function findImporters(context: Rollup.PluginContext): Promise<Map<string, string>> {
    const known = new Map<string, string>()
    for (const [importer, sources] of imports.get(context.environment.name) ?? []) {
      for (const source of sources) {
        const path = pathOf((await context.resolve(source, importer, { skipSelf: true }))?.id ?? '')
        if (path && isOurs(path)) known.set(path, pathOf(importer))
      }
    }
    return known
  }

  /** Quem importou quem até `file`, sem a parte do framework, que é igual em toda página. */
  function chain(importers: Map<string, string>, file: string): string {
    const steps = [file]
    for (let next = importers.get(file); next && !steps.includes(next); next = importers.get(next)) steps.unshift(next)
    return steps.filter((step) => !/^app\/client\/(?:index\.html|src\/framework\/)/.test(step)).join('\n    → ')
  }

  async function leak(context: Rollup.PluginContext, path: string, importer?: string, line?: number): Promise<string> {
    const importers = await findImporters(context)
    const from = importer ?? importers.get(path) ?? ''
    return (
      `Código do servidor no navegador: ${from} importa ${path}.\n    ${chain(importers, from)}\n    → ${path}\n` +
      (line === undefined ? '' : `    em ${from}:${line}:1\n`) +
      'O que fazer: tipo entra com `import type`; constante dos dois lados mora em app/shared; dado, busque-o na ' +
      "página (server component) e passe por props, ou chame uma rota da API ou uma Server Action ('use server')."
    )
  }

  const inServerFolder = (path: string) =>
    /^(?:app\/server|config)\//.test(path) || frameworkPath(path)?.startsWith('config/') === true

  function isServerFile(path: string, id: string): boolean {
    if (!inServerFolder(path)) return false
    // `?raw`, `?url` e `?worker` levam o arquivo como está escrito, e não a chamada da ação.
    if (/[?&](?:raw|url|inline|worker|sharedworker)\b/.test(id)) return true
    return !(hasActions && SCRIPT.test(path) && hasDirective(readFileSync(id.split('?')[0] ?? id, 'utf8'), 'server'))
  }

  /** O arquivo do servidor que `new URL(url, import.meta.url)` levaria ao navegador, achado como o Vite o acha. */
  async function serverFileAt(context: Rollup.PluginContext, url: string, importer: string) {
    const from = dirname(importer.split('?')[0] ?? importer)
    const sources = /^[./]/.test(url) ? [url] : [url, `./${url}`]
    const resolved = await Promise.all(sources.map((source) => context.resolve(source, importer, { skipSelf: true })))
    const plain = url.split(/[?#]/)[0] ?? url
    const files = [...resolved.map((found) => found?.id ?? ''), join(from, plain), join(viteRoot, plain)]
    return files
      .filter((file) => file && existsSync(file.split('?')[0] ?? file))
      .map(pathOf)
      .find(inServerFolder)
  }

  return {
    name: 'fluxstack:boundary',
    enforce: 'pre',

    configResolved({ plugins, root: siteRoot }) {
      viteRoot = siteRoot
      // Sem o plugin do RSC (modo SPA), um arquivo 'use server' iria inteiro para o navegador.
      hasActions = plugins.some(({ name }) => name === 'rsc:use-client')
    },

    async resolveId(source, importer, options) {
      // `scan`: a busca de dependências do dev lê os arquivos antes de as ações virarem chamadas.
      if (!importer || (options as { scan?: boolean }).scan) return null
      const environment = this.environment.name
      const from = pathOf(importer)
      if (!isOurs(from)) return null

      const known = imports.get(environment) ?? new Map<string, Set<string>>()
      imports.set(environment, known)
      known.set(importer, (known.get(importer) ?? new Set()).add(source))

      const ofBun = /^bun(?::|$)/.test(source)
      if (environment !== 'client' || !(ofBun || isBuiltin(source))) return null
      const resolved = await this.resolve(source, importer, { ...options, skipSelf: true })
      // O Vite troca `fs`, `node:crypto`... por um módulo vazio, que só quebra quando a tela abre.
      if (ofBun || resolved?.id.startsWith('__vite-browser-external')) this.error(await leak(this, source, from))
      return resolved
    },

    async load(id) {
      // `ssr` são os mesmos componentes montados no servidor: recusar ali mostra o erro já no lugar da página.
      const { name } = this.environment
      if (name !== 'client' && name !== 'ssr') return
      const path = pathOf(id)
      if (name === 'ssr' && path.startsWith('app/server/live/')) return // só o navegador recebe stubs em todo caso
      if (isServerFile(path, id)) this.error(await leak(this, path))
    },

    async transform(code, id) {
      const path = pathOf(id)
      if (this.environment.name === 'client' && isOurs(path) && SCRIPT.test(path)) {
        for (const { url, line } of fileUrls(path, code)) {
          const file = await serverFileAt(this, url, id)
          if (file) this.error(await leak(this, file, path, line))
        }
        return null
      }
      if (this.environment.name !== 'rsc' || !isOurs(path) || !SCRIPT.test(path) || hasDirective(code, 'client'))
        return null
      const found = findClientOnly(code)
      if (!found) return null
      const steps = chain(await findImporters(this), path)
      this.error(
        `${path}:${found.line} usa ${found.name}, que só funciona no navegador, dentro de um server component.\n` +
          (steps === path ? '' : `    ${steps}\n`) +
          `    em ${path}:${found.line}:1\n` +
          `O que fazer: comece ${path} com a linha 'use client'.`,
      )
    },
  }
}
