/**
 * Só no desenvolvimento: mudar um arquivo do servidor o religa, e o Vite recarrega a página. O que foi digitado volta, para
 * não preencher o formulário de novo a cada mudança. Recarregar à mão continua limpando tudo. Senha não é guardada.
 */
type Field = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement

interface Kept {
  /** Posição entre os campos da página e quem ele é: se a mudança trocou os campos, nada volta no lugar errado. */
  at: number
  who: string
  value: string
  checked: boolean
}

const KEY = 'fluxstack:digitado'
const SKIPPED = new Set(['password', 'file', 'hidden', 'submit', 'button', 'reset', 'image'])
const TRY_EVERY_MS = 50
const GIVE_UP_MS = 5000

const fields = () => [...document.querySelectorAll<Field>('input, textarea, select')]
const whoIs = (field: Field) => `${field.tagName} ${field.type} ${field.name} ${field.id}`
const isMark = (field: Field): field is HTMLInputElement => field.type === 'checkbox' || field.type === 'radio'

/** Campos em que a pessoa mexeu: os outros ficam com o que a página nova trouxer. */
const touched = new WeakSet<EventTarget>()
/** O recarregamento que vem aí é do Vite. */
let restarting = false

export function keep(): void {
  const kept: Kept[] = []
  fields().forEach((field, at) => {
    if (!touched.has(field) || SKIPPED.has(field.type)) return
    kept.push({ at, who: whoIs(field), value: field.value, checked: isMark(field) && field.checked })
  })
  if (kept.length > 0) sessionStorage.setItem(KEY, JSON.stringify({ path: location.pathname, kept }))
}

/** Antes de o React assumir o campo, o valor posto aqui seria apagado por ele. */
const isReady = (field: Field) => Object.keys(field).some((key) => key.startsWith('__reactFiber$'))

function putBack(field: Field, { value, checked }: Kept): void {
  if (isMark(field)) {
    if (field.checked !== checked) field.click()
    return
  }
  // O setter do protótipo: pelo do elemento, o React acharia que o valor já era este e ignoraria o evento.
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), 'value')?.set?.call(field, value)
  field.dispatchEvent(new Event(field.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }))
}

export function restore(): void {
  const saved = sessionStorage.getItem(KEY)
  sessionStorage.removeItem(KEY)
  if (!saved) return
  const { path, kept } = JSON.parse(saved) as { path: string; kept: Kept[] }
  if (path !== location.pathname) return
  const until = Date.now() + GIVE_UP_MS
  const tryAgain = (left: Kept[]) => {
    const now = fields()
    const waiting = left.filter((one) => {
      const field = now[one.at]
      if (!field || whoIs(field) !== one.who || !isReady(field)) return true
      // A pessoa já voltou a digitar nele.
      if (!touched.has(field)) putBack(field, one)
      touched.add(field)
      return false
    })
    if (waiting.length > 0 && Date.now() < until) setTimeout(tryAgain, TRY_EVERY_MS, waiting)
  }
  tryAgain(kept)
}

export function keepTypedOnRestart(hot: { on(event: string, run: () => void): void }): void {
  for (const type of ['input', 'change']) {
    document.addEventListener(type, ({ target }) => target && touched.add(target), { capture: true })
  }
  const soon = () => {
    restarting = true
  }
  hot.on('vite:ws:disconnect', soon)
  hot.on('vite:beforeFullReload', soon)
  // O servidor voltou sem recarregar a página.
  hot.on('vite:ws:connect', () => {
    restarting = false
  })
  // Na saída, e não na queda: enquanto o servidor religa, a pessoa continua digitando.
  window.addEventListener('pagehide', () => restarting && keep())
  restore()
}
