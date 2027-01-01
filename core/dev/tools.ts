/**
 * Os erros e o terminal do `bun run dev`. Recebe tudo que falha no servidor e no navegador, acha o lugar no arquivo
 * original, escreve no terminal uma vez só e mostra na aba aberta.
 *
 * O navegador recebe os erros pela conexão do Vite, e só as abas desta máquina.
 */
import chalk from 'chalk'
import { networkInterfaces } from 'os'
import { join } from 'path'
import { existsSync, readFileSync, writeFileSync } from 'fs'
import type { ViteDevServer } from 'vite'
import type { LiveRefusal } from '@fluxstack/live'
import { hasDirective } from '../build/boundary-plugin'
import type { ErrorInfo } from '../server/monitoring/errors'
import type { DevTools } from '../utils/dev-tools'
import { isLocalVisitor } from '../utils/local-visitor'
import { LOGGER_CONFIG } from '../utils/logger/config'
import { currentScope, type RequestScope } from '../utils/request-scope'
import { FLUXSTACK_VERSION } from '../utils/version'
import { isPageRoute } from '../utils/page-route'
import { describeDevError, type DescribeOptions } from './describe'
import { errorPageHtml } from './error-page'
import { LIVE_HINTS, ROOM_HINTS, UNDECLARED_FIELDS, undeclaredFieldsNotice } from './hints'
import { livePlace, routePlace } from './find-place'
import { devErrorText, placeText } from './print'
import { cleanPath, isProjectFile, mapPlace, parseStack, relativePath, VITE_WRAPPER_LINES } from './stack'
import { EVENTS, type BrowserError, type DevError, type Frame, type Place, type ShownErrors } from './types'

interface PendingRequest {
  method: string
  /** A página que pediu: ela mesma ou, numa chamada da API, a que está aberta. */
  page: string | null
  note?: string
}

/** O mesmo erro neste intervalo é o mesmo acontecimento: o Vite e o pedido da página o contam cada um uma vez. */
const SAME_EVENT_MS = 3000

/** Pedidos que o próprio framework faz: não são do interesse de quem desenvolve. */
const OWN_REQUESTS = /^\/(?:api\/(?:__|live\/)|\.well-known\/|@|src\/|node_modules\/)/

/** Aviso de rotina de plugin instalado do npm. */
const PLUGIN_NOISE = /client hook registered/

const VITE_NOISE = /configLoader: 'native'|vite-tsconfig-paths|optimized dependencies changed|inconsistently optimized/

const TITLES: Record<ErrorInfo['source'], (name: string) => string> = {
  page: (name) => `Página ${name}`,
  action: (name) => `Server Action em ${name}`,
  route: (name) => `Rota ${name}`,
  live: (name) => `Live Component ${name}`,
  after: () => 'Tarefa do after()',
  job: (name) => `Tarefa ${name}`,
  process: () => 'Promessa sem await nem catch',
}

/** O processo reinicia a cada mudança no servidor: só a primeira vez mostra os endereços. */
function devRun(): { again: boolean; startedAt: number } {
  const { FLUXSTACK_DEV_MARK: mark, FLUXSTACK_DEV_STARTED: startedAt = performance.timeOrigin } = process.env
  const again = mark !== undefined && existsSync(mark)
  if (mark && !again) writeFileSync(mark, '')
  return { again, startedAt: Number(startedAt) }
}

export function createDevTools(root = process.cwd()): DevTools {
  // Com LOG_FORMAT=json ou LOG_TO_FILE, quem lê o log espera o formato de sempre.
  const terminal = LOGGER_CONFIG.format === 'pretty' && !LOGGER_CONFIG.logToFile
  const requests = new WeakMap<RequestScope, PendingRequest>()
  /** Erros na tela, por página. A chave null vale para qualquer página. */
  const shown = new Map<string | null, DevError[]>()
  const printed = new Map<string, number>()
  const componentStacks = new WeakMap<object, string>()
  const localTabs = new Set<{ send(data: string): void }>()
  let vite: ViteDevServer | undefined

  const write = (text: string) => {
    if (terminal) console.log(text)
  }

  function printError(error: DevError): void {
    const last = printed.get(error.id)
    printed.set(error.id, Date.now())
    if (last === undefined) write(`\n${devErrorText(error)}\n`)
    else if (Date.now() - last > SAME_EVENT_MS) {
      write(`  ${chalk.red('✖')} De novo: ${error.message} ${error.place ? chalk.cyan(placeText(error.place)) : ''}`)
    }
  }

  function send(event: string, data?: ShownErrors): void {
    const message = JSON.stringify({ type: 'custom', event, data })
    for (const tab of localTabs) tab.send(message)
  }

  const publish = (page: string | null) => send(EVENTS.show, { page, errors: shown.get(page) ?? [] })

  function askedBy(): PendingRequest | undefined {
    const scope = currentScope()
    return scope && requests.get(scope)
  }

  /** A página de onde veio o pedido em andamento; null se não se sabe. */
  const openPage = () => askedBy()?.page ?? null

  const isProjectError = (error: unknown) =>
    error instanceof Error && parseStack(error.stack ?? '').some(({ file }) => isProjectFile(relativePath(root, file)))

  function show(error: DevError, page: string | null): void {
    const errors = shown.get(page) ?? []
    if (!errors.some(({ id }) => id === error.id)) shown.set(page, [...errors, error].slice(-20))
    publish(page)
  }

  /** O módulo como o Vite o compilou para o servidor. As telas ('use client') rodam no ambiente `ssr`. */
  function serverModule(file: string) {
    const environments = vite?.environments
    if (!environments) return undefined
    const isScreen = /\.[jt]sx?$/.test(file) && hasDirective(readFileSync(file, 'utf8'), 'client')
    for (const name of isScreen ? ['ssr'] : ['rsc', 'ssr']) {
      for (const module of environments[name]?.moduleGraph.getModulesByFile(file) ?? []) {
        const map = module.transformResult?.map
        if (map && 'version' in map) return map
      }
    }
    return undefined
  }

  /** Página e Server Action rodam compiladas pelo Vite; o resto do servidor, direto pelo Bun, que já dá a linha certa. */
  function fromPage(frame: Frame): Frame {
    const absolute = cleanPath(frame.file)
    const file = relativePath(root, absolute)
    try {
      const map = isProjectFile(file) ? serverModule(absolute) : undefined
      const place = map && mapPlace(map, frame.line - VITE_WRAPPER_LINES, frame.column)
      if (place) return { ...frame, file, ...place }
    } catch {
      // sem o mapa, a linha é a do código compilado
    }
    return { ...frame, file }
  }

  function fromBrowser(frame: Frame): Frame {
    const url = decodeURI(new URL(frame.file, 'http://localhost').pathname)
    const graph = vite?.environments.client?.moduleGraph
    const module = graph?.urlToModuleMap.get(url) ?? graph?.getModuleById(url)
    const file = module?.file ? relativePath(root, module.file) : url.replace(/^\//, '')
    const map = module?.transformResult?.map
    const place = map && 'version' in map ? mapPlace(map, frame.line, frame.column) : null
    return { ...frame, file, ...place }
  }

  const describe = (error: unknown, options: Omit<DescribeOptions, 'root'>) =>
    describeDevError(error, { componentStack: componentStacks.get(error as object), ...options, root })

  /** `true` se é erro de compilação: vale para toda página, e já se sabe o arquivo sem olhar a pilha. */
  const isCompile = (error: DevError) => error.place !== undefined && error.stack.length + error.hidden.length === 0

  function compileError(error: unknown): DevError | null {
    const described = describe(error, { title: 'Erro ao compilar' })
    return isCompile(described) ? described : null
  }

  /** Alguém salvou um arquivo: o que estava na tela pode ter sido corrigido. */
  function filesChanged(): void {
    // O Vite pode avisar da mesma gravação mais de uma vez, a segunda já depois do erro.
    for (const [id, at] of printed) if (Date.now() - at > SAME_EVENT_MS) printed.delete(id)
    const pages = [...shown.keys()]
    for (const page of pages) {
      shown.delete(page)
      publish(page)
    }
    if (pages.length > 0) send(EVENTS.retry)
  }

  function browserError({ name, message, stack, page }: BrowserError): void {
    const error = Object.assign(new Error(message), { name, stack })
    const mismatch = hydrationMismatch(message)
    const described = describe(error, {
      title: `Navegador em ${page}`,
      toOriginal: fromBrowser,
      ...(mismatch && {
        place: mismatch.component ? componentPlace(mismatch.component) : undefined,
        hint:
          'o servidor e o navegador montaram coisas diferentes. Hora, número sorteado, window e localStorage mudam ' +
          'entre os dois: leia-os num useEffect, ou ponha a parte dentro de <ClientOnly>.',
      }),
    })
    const shownError = mismatch
      ? { ...described, message: 'A tela do navegador saiu diferente do HTML do servidor', diff: mismatch.diff }
      : described
    printError(shownError)
    show(shownError, page)
  }

  /** O arquivo que declara este componente, entre os que o navegador carregou. */
  function componentPlace(component: string) {
    const declaration = new RegExp(`(?:function|const|class)\\s+${component}\\b`)
    for (const file of vite?.environments.client?.moduleGraph.fileToModulesMap.keys() ?? []) {
      const path = relativePath(root, file)
      if (!isProjectFile(path) || !/\.[jt]sx$/.test(path)) continue
      const lines = readFileSync(file, 'utf8').split('\n')
      const index = lines.findIndex((line) => declaration.test(line))
      if (index >= 0) return { file: path, line: index + 1, column: 1 }
    }
    return undefined
  }

  /** A primeira página lê e compila uma centena de arquivos: começa já, antes de alguém abrir o navegador. */
  async function prepareFirstPage(): Promise<void> {
    const { isRunnableDevEnvironment } = await import('vite')
    if (!vite) return
    const { rsc, ssr } = vite.environments
    if (!rsc || !isRunnableDevEnvironment(rsc) || !isRunnableDevEnvironment(ssr)) return
    try {
      await rsc.runner.import(join(import.meta.dirname, '../client/framework/entry.rsc.tsx').replaceAll('\\', '/'))
      await ssr.runner.import(join(import.meta.dirname, '../client/framework/entry.ssr.tsx').replaceAll('\\', '/'))
    } catch {
      // quem abrir a página recebe o erro inteiro
    }
  }

  function liveProblem(component: string, message: string, place: Place | undefined, hint: string): void {
    const error = Object.assign(new Error(message), { stack: '' })
    const described = describe(error, { title: `Live Component ${component}`, place, hint })
    printError(described)
    show(described, openPage())
  }

  return {
    terminal,

    report(error, info) {
      const compile = compileError(error)
      const name = info.name ?? ''
      const own = isProjectError(error)
      const described =
        compile ??
        describe(error, {
          title: TITLES[info.source](name),
          toOriginal: info.source === 'page' || info.source === 'action' ? fromPage : undefined,
          // Sem linha do projeto na pilha, ao menos a rota.
          place: info.source === 'route' && !own ? routePlace(root, askedBy()?.method ?? 'GET', name) : undefined,
          hint:
            info.source === 'process' ? 'ponha `await` na chamada, ou `.catch(...)` se ela puder falhar.' : undefined,
        })
      printError(described)
      show(described, openPage())
    },

    drawing(error, stack) {
      if (error instanceof Error && stack) componentStacks.set(error, stack)
    },

    refused({ code, message, component, name }: LiveRefusal) {
      // O campo vai na mensagem: `$field` grava pela action `setValue`, e o nome seria o dela.
      const field = /cannot write '(\w+)'/.exec(message)?.[1]
      const line = /write in the class: (static updatableFields = \[[\w', ]*\] as const)/.exec(message)?.[1]
      const hint = LIVE_HINTS[code]?.(component, field ?? name ?? '', line)
      if (!hint) return
      liveProblem(component, message, livePlace(root, component, code), hint)
    },

    log(level, message, args, file) {
      const [, component, warning] = /^\[LiveRoom\] (\w+): (.+)$/s.exec(String(message)) ?? []
      const roomHint = warning && ROOM_HINTS.find(([pattern]) => pattern.test(warning))?.[1]
      if (component && roomHint) return liveProblem(component, warning, livePlace(root, component, 'ROOM'), roomHint)
      if (PLUGIN_NOISE.test(String(message))) return
      const error = args.find((arg) => arg instanceof Error)
      const undeclared = UNDECLARED_FIELDS.exec(String(message))?.[1]?.split(', ')
      const places = undeclared?.map((name) => {
        const place = livePlace(root, name, 'CLASS')
        return { name, place: place && `${place.file}:${place.line}` }
      })
      const text = [places ? undeclaredFieldsNotice(places) : message, ...args.filter((arg) => arg !== error)]
        .map((part) => (typeof part === 'string' ? part : Bun.inspect(part)))
        .join(' ')
      if (error) return printError(describe(error, { title: text }))
      const symbol = { debug: chalk.dim('·'), info: chalk.cyan('○'), warn: chalk.yellow('⚠'), error: chalk.red('✖') }
      const path = file.replace(/\\/g, '/')
      const from = isProjectFile(path) ? chalk.dim(` ${path}`) : ''
      write(`  ${symbol[level]} ${text.replace(/\n/g, '\n      ')}${from}`)
    },

    request(method, path, status, ms) {
      if (OWN_REQUESTS.test(path) && status < 500) return
      const note = askedBy()?.note
      const color = status >= 500 ? chalk.red : status >= 400 ? chalk.yellow : status >= 300 ? chalk.cyan : chalk.green
      const time = ms > 1000 ? chalk.yellow(`${(ms / 1000).toFixed(1)} s`) : `${ms} ms`
      write(`  ${method} ${path} ${color(status)} ${chalk.dim('em')} ${time}${note ? chalk.dim(` — ${note}`) : ''}`)
    },

    began(request, local) {
      const scope = currentScope()
      if (!scope || !local) return
      const { method } = request
      const { pathname, origin } = new URL(request.url)
      if (isPageRoute(pathname)) {
        const page = pathname.replace(/\.rsc$/, '') || '/'
        requests.set(scope, { method, page })
        shown.delete(page)
        return
      }
      const from = URL.parse(request.headers.get('referer') ?? '')
      requests.set(scope, { method, page: from?.origin === origin ? from.pathname : null })
    },

    note(reason) {
      const request = askedBy()
      // Pode citar um campo escolhido pelo navegador: uma linha só.
      if (request) request.note = reason.replace(/\p{Cc}+/gu, ' ')
    },

    pageDone() {
      const page = openPage()
      if (page) publish(page)
    },

    errorPage(error) {
      const described = compileError(error) ?? describe(error, { title: 'Página', toOriginal: fromPage })
      return new Response(errorPageHtml(described, '<script type="module" src="/@fluxstack/dev"></script>'), {
        status: 500,
        headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
      })
    },

    ready({ port, host, swagger }) {
      void prepareFirstPage()
      const run = devRun()
      const time = `${Math.round(run.again ? performance.now() : Date.now() - run.startedAt)} ms`
      if (run.again) return write(`  ${chalk.green('✓')} Religado em ${time}`)
      const open = /^(?:0\.0\.0\.0|::)$/.test(host)
      const network = Object.values(networkInterfaces())
        .flat()
        .find((address) => address?.family === 'IPv4' && !address.internal)?.address
      const url = `http://${open ? 'localhost' : host}:${port}`
      write(
        [
          '',
          `  ${chalk.bold.magenta('FluxStack')} ${chalk.dim(FLUXSTACK_VERSION)}`,
          '',
          `  Site    ${chalk.cyan(url)}`,
          ...(open && network ? [`  Rede    ${chalk.cyan(`http://${network}:${port}`)}`] : []),
          ...(swagger ? [`  API     ${chalk.cyan(`${url}/swagger`)}`] : []),
          '',
          `  ${chalk.green('✓')} Pronto em ${time}`,
          '',
        ].join('\n'),
      )
    },

    connect(server) {
      vite = server
      const { ws, watcher } = server
      ws.on('connection', (socket, request) => {
        const { host, 'x-forwarded-for': forwarded } = request.headers
        if (!isLocalVisitor(request.socket.remoteAddress, host, String(forwarded ?? ''))) return
        localTabs.add(socket)
        socket.on('close', () => localTabs.delete(socket))
      })
      ws.on(EVENTS.hello, (page: string) => {
        publish(null)
        publish(page)
      })
      ws.on(EVENTS.browserError, (error: BrowserError, client) => {
        if (localTabs.has(client.socket)) browserError(error)
      })
      watcher.on('change', filesChanged).on('add', filesChanged).on('unlink', filesChanged)
    },

    viteLogger: {
      hasWarned: false,
      info: () => {},
      warn(text) {
        if (!VITE_NOISE.test(text)) write(`  ${chalk.yellow('⚠')} ${text}`)
      },
      warnOnce(text) {
        this.warn(text)
      },
      error(text, { error, environment } = {}) {
        const message = text.replace(/^Internal [Ss]erver [Ee]rror:?\s*|\n\s+at .*$/gs, '')
        const described = compileError(error ?? Object.assign(new Error(message), { stack: '' }))
        if (described) {
          printError(described)
          // No servidor, só interessa à aba que mostra essa página: ela pede de novo e recebe o erro.
          if (environment?.includes('rsc')) send(EVENTS.retry)
          else show(described, null)
        } else if (!/Failed to reload/.test(text)) write(`  ${chalk.red('✖')} ${text}`)
      },
      clearScreen: () => {},
      hasErrorLogged: () => false,
    },
  }
}

/** O React mostra a árvore com `+` no que o navegador montou e `-` no que veio do servidor. */
export function hydrationMismatch(message: string) {
  if (!/hydration-mismatch|^Hydration failed/.test(message)) return null
  // Antes do endereço vem uma lista de motivos, também com `-`.
  const [, tree = ''] = message.split(/hydration-mismatch\n/)
  const lines = tree.split('\n')
  const side = (sign: string) =>
    lines
      .filter((line) => line.startsWith(sign))
      .map((line) => line.slice(1).trim())
      .join(' ')
  const first = lines.findIndex((line) => /^[+-]\s/.test(line))
  // O componente mais próximo acima da diferença: nomes de componente começam com maiúscula.
  const component = lines
    .slice(0, Math.max(0, first))
    .reverse()
    .map((line) => /^\s*<([A-Z]\w*)/.exec(line)?.[1])
    .find(Boolean)
  return { component, diff: { server: side('-') || '(nada)', browser: side('+') || '(nada)' } }
}
