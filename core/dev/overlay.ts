/**
 * A tela de erro do desenvolvimento, no navegador. Sem React: ela precisa aparecer justamente quando ele quebra.
 * Só entra na página pelo plugin de core/dev/vite-plugin.ts, que não existe no build.
 */
import type { ViteHotContext } from 'vite/types/hot.d.ts'
import { EVENTS, type BrowserError, type DevError, type ShownErrors } from './types'

type Child = Node | string | false | undefined

function el(tag: string, attributes: Record<string, string>, ...children: Child[]): HTMLElement {
  const element = document.createElement(tag)
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value)
  // Sempre como texto: a mensagem pode ter HTML.
  element.append(...children.filter((child) => child !== false && child !== undefined))
  return element
}

function button(label: string, onClick: () => void, attributes: Record<string, string> = {}): HTMLElement {
  const element = el('button', { type: 'button', ...attributes }, label)
  element.addEventListener('click', onClick)
  return element
}

const STYLE = `
:host { all: initial; }
* { box-sizing: border-box; }
.back { position: fixed; inset: 0; z-index: 2147483646; overflow: auto; padding: 6vh 16px; background: rgb(8 9 12 / .72); font: 15px/1.55 system-ui, sans-serif; color: #e7e8ec; }
.card { max-width: 960px; margin: 0 auto; border-radius: 12px; border: 1px solid #2b2d36; border-top: 3px solid #ff5d5d; background: #15161b; box-shadow: 0 24px 80px rgb(0 0 0 / .5); }
.bar { display: flex; align-items: center; gap: 8px; padding: 12px 20px; border-bottom: 1px solid #2b2d36; color: #9a9dab; font-size: 13px; }
.bar b { margin-right: auto; font-weight: 500; }
.body { padding: 20px; }
h1 { margin: 0 0 16px; font-size: 19px; line-height: 1.4; font-weight: 600; white-space: pre-wrap; overflow-wrap: anywhere; color: #ff8f8f; }
button { font: inherit; font-size: 13px; color: #e7e8ec; background: #23252e; border: 1px solid #363945; border-radius: 6px; padding: 4px 10px; cursor: pointer; }
button:hover { background: #2e313c; }
button:focus-visible, summary:focus-visible { outline: 2px solid #8ab4ff; outline-offset: 2px; }
button:disabled { opacity: .4; cursor: default; }
.place { display: flex; justify-content: space-between; align-items: center; gap: 12px; padding: 8px 12px; border: 1px solid #2b2d36; border-bottom: 0; border-radius: 8px 8px 0 0; background: #1b1d24; font: 13px ui-monospace, Consolas, monospace; overflow-wrap: anywhere; }
.code { margin: 0; padding: 10px 0; border: 1px solid #2b2d36; border-radius: 0 0 8px 8px; background: #101116; font: 13px/1.6 ui-monospace, Consolas, monospace; overflow-x: auto; }
.code div { padding: 0 12px; white-space: pre; min-width: max-content; }
.code i { display: inline-block; width: 3.5em; font-style: normal; color: #626675; user-select: none; }
.code .hit { background: #3a1a1f; box-shadow: inset 3px 0 #ff5d5d; }
.code .arrow { color: #ff5d5d; }
.hint { margin: 16px 0 0; padding: 12px 14px; border-radius: 8px; background: #14261d; border: 1px solid #24543c; white-space: pre-wrap; overflow-wrap: anywhere; }
.hint b { color: #7fe0ac; }
.diff { margin: 0 0 16px; font: 13px/1.7 ui-monospace, Consolas, monospace; overflow-wrap: anywhere; }
.diff .out { color: #ff8f8f; } .diff .in { color: #7fe0ac; }
h2 { margin: 20px 0 6px; font-size: 13px; font-weight: 600; color: #9a9dab; }
ul { list-style: none; margin: 0; padding: 0; font: 13px/1.6 ui-monospace, Consolas, monospace; overflow-wrap: anywhere; }
li button { width: 100%; text-align: left; border: 0; background: none; padding: 3px 6px; font: inherit; }
li span { color: #9a9dab; }
details { margin-top: 14px; color: #9a9dab; } summary { cursor: pointer; font-size: 13px; }
.pill { position: fixed; left: 16px; bottom: 16px; z-index: 2147483646; border-radius: 999px; padding: 8px 16px; background: #b3262e; border-color: #ff5d5d; color: #fff; font: 600 13px system-ui, sans-serif; }
`

const KEYWORDS =
  /^(?:import|from|export|default|async|await|function|return|const|let|var|new|if|else|throw|class|static|extends|type|interface|null|undefined|true|false)$/

/** Cores do código: texto, comentário e palavra da linguagem bastam para ler. */
function colored(text: string): Node[] {
  return text.split(/('[^']*'|"[^"]*"|`[^`]*`|\/\/.*$|\b[a-z]+\b)/).map((part) => {
    const color = /^['"`]/.test(part)
      ? '#a5d6a7'
      : part.startsWith('//')
        ? '#626675'
        : KEYWORDS.test(part)
          ? '#c4a7ff'
          : ''
    return color ? el('span', { style: `color:${color}` }, part) : document.createTextNode(part)
  })
}

const placeText = ({ file, line, column }: { file: string; line: number; column: number }) =>
  `${file}:${line}:${column}`

const openEditor = (place: { file: string; line: number; column: number }) =>
  void fetch(`/@fluxstack/editor?file=${encodeURIComponent(placeText(place))}`)

const host = document.createElement('fluxstack-dev-error')
const root = host.attachShadow({ mode: 'open' })
/** Por página; null vale para todas. */
const errors = new Map<string | null, DevError[]>()
/** Fechados pela pessoa: ficam só no botão do canto. */
const closed = new Set<string>()
let index = 0
let timer: ReturnType<typeof setTimeout> | undefined

const current = () => [...(errors.get(null) ?? []), ...(errors.get(location.pathname) ?? [])]

const asText = ({ title, message, place, hint, stack }: DevError) =>
  [
    `${title}: ${message}`,
    place && placeText(place),
    hint && `O que fazer: ${hint}`,
    ...stack.map((frame) => `  em ${frame.fn} ${placeText(frame)}`),
  ]
    .filter(Boolean)
    .join('\n')

function card(error: DevError, total: number, close: () => void): HTMLElement {
  const { title, message, place, code, hint, diff, stack, hidden, causes } = error
  const move = (step: number) => {
    index += step
    draw()
  }
  const previous = button('‹', () => move(-1), { 'aria-label': 'Erro anterior' })
  const next = button('›', () => move(1), { 'aria-label': 'Próximo erro' })
  previous.toggleAttribute('disabled', index === 0)
  next.toggleAttribute('disabled', index === total - 1)
  return el(
    'div',
    { class: 'card', role: 'alertdialog', 'aria-label': title },
    el(
      'div',
      { class: 'bar' },
      ...(total > 1 ? [previous, `${index + 1} de ${total}`, next] : []),
      el('b', {}, title),
      button('Copiar', () => void navigator.clipboard.writeText(asText(error))),
      button('Fechar', close, { title: 'Esc' }),
    ),
    el(
      'div',
      { class: 'body' },
      el('h1', {}, message),
      diff &&
        el(
          'div',
          { class: 'diff' },
          el('div', { class: 'out' }, `− servidor:  ${diff.server}`),
          el('div', { class: 'in' }, `+ navegador: ${diff.browser}`),
        ),
      place &&
        el(
          'div',
          { class: 'place' },
          placeText(place),
          button('Abrir no editor', () => openEditor(place), { class: 'open' }),
        ),
      code &&
        el(
          'div',
          { class: 'code' },
          ...code.flatMap(({ line, text }) => {
            const hit = line === place?.line
            const row = el('div', hit ? { class: 'hit' } : {}, el('i', {}, String(line)), ...colored(text))
            const before = text.slice(0, (place?.column ?? 1) - 1).replace(/\S/g, ' ')
            return hit ? [row, el('div', { class: 'arrow' }, el('i', {}, ''), `${before}^`)] : [row]
          }),
        ),
      hint && el('div', { class: 'hint' }, el('b', {}, 'O que fazer: '), hint),
      ...causes.map((cause) => el('div', {}, el('h2', {}, 'Causa'), cause)),
      stack.length > 1 && el('h2', {}, 'Por onde passou'),
      stack.length > 1 &&
        el(
          'ul',
          {},
          ...stack.map((frame) => {
            const row = button('', () => openEditor(frame))
            row.append(`${frame.fn || '(função sem nome)'} `, el('span', {}, placeText(frame)))
            return el('li', {}, row)
          }),
        ),
      hidden.length > 0 &&
        el(
          'details',
          {},
          el('summary', {}, `${hidden.length} linhas do framework e de bibliotecas`),
          el('ul', {}, ...hidden.map((frame) => el('li', {}, `${frame.fn} ${placeText(frame)}`))),
        ),
    ),
  )
}

function draw(): void {
  const list = current()
  if (list.length === 0) {
    host.remove()
    return
  }
  index = Math.max(0, Math.min(index, list.length - 1))
  const open = list.some(({ id }) => !closed.has(id))
  const error = list[index]
  if (!error) return
  const close = () => {
    for (const { id } of list) closed.add(id)
    draw()
  }
  const reopen = () => {
    closed.clear()
    draw()
  }
  root.replaceChildren(
    el('style', {}, STYLE),
    open
      ? el('div', { class: 'back' }, card(error, list.length, close))
      : button(list.length === 1 ? '1 erro' : `${list.length} erros`, reopen, { class: 'pill' }),
  )
  if (!host.isConnected) document.documentElement.append(host)
}

/** Espera um instante: ao salvar, a lista esvazia e volta em seguida se o erro continua. */
function drawSoon(): void {
  clearTimeout(timer)
  timer = setTimeout(draw, 120)
}

window.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') root.querySelector<HTMLElement>('.back .bar button:last-child')?.click()
})

// Só o erro que derrubou a página inteira vem dentro dela.
const embedded = document.getElementById('fluxstack-dev-error')?.textContent
if (embedded) {
  errors.set(null, [JSON.parse(embedded)])
  draw()
  // Um `bun add` não muda arquivo nenhum do projeto que o Vite vigie: ao voltar do terminal, tenta de novo.
  window.addEventListener('focus', () => location.reload())
}

const hot = import.meta.hot as unknown as ViteHotContext | undefined
if (hot) {
  /** O servidor já contou estes: os de componente de servidor trazem `digest`, e os do Live, a classe `LiveError`. */
  const knownToServer = (error: Error) =>
    'digest' in error ||
    (error.name === 'LiveError' && 'code' in error && !/^(?:NOT_|TIMEOUT)/.test(String(error.code)))

  const tell = (error: unknown) => {
    if (!(error instanceof Error) || knownToServer(error)) return
    const { name, message, stack = '' } = error
    hot.send(EVENTS.browserError, { name, message, stack, page: location.pathname } satisfies BrowserError)
  }
  window.addEventListener('error', (event) => tell(event.error))
  window.addEventListener('unhandledrejection', (event) => tell(event.reason))

  // O que uma tela de erro do app segurou, e um atributo diferente na hidratação, o React só escreve no console.
  const { error: original } = console
  console.error = (...args: unknown[]) => {
    original(...args)
    const [format, ...rest] = args
    if (typeof format !== 'string') return
    if (format.startsWith('%o\n\n%s')) tell(rest[0])
    else if (format.includes('hydration-mismatch') || rest.some((arg) => String(arg).includes('hydration-mismatch')))
      tell(new Error([format.replace(/%s/g, ''), ...rest].join('\n')))
  }

  hot.on(EVENTS.show, ({ page, errors: list }: ShownErrors) => {
    errors.set(page, list)
    drawSoon()
  })
  hot.on(EVENTS.retry, () => {
    const router = (window as { __rscRouter?: { refresh(): unknown } }).__rscRouter
    if (router && !embedded) void router.refresh()
    else location.reload()
  })
  hot.send(EVENTS.hello, location.pathname)
  window.navigation?.addEventListener('currententrychange', drawSoon)
}
