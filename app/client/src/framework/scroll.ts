// Rolagem na navegação sem recarregar. O navegador restauraria a posição antes de
// o conteúdo trocar; por isso o controle é nosso enquanto a página está aberta.

const STORAGE_KEY = 'fluxstack:scroll'
const MAX_ENTRIES = 100
/** Com `_loading`, o conteúdo que falta pode chegar depois; mais que isso, desiste. */
const WAIT_MS = 5_000

function readSaved(): [string, number][] {
  try {
    return JSON.parse(window.sessionStorage.getItem(STORAGE_KEY) ?? '[]') as [string, number][]
  } catch {
    return []
  }
}

export interface ScrollMemory {
  /** A entrada do histórico que está na tela agora. */
  enter(key: string): void
  /** Volta para onde o usuário estava nesta entrada (ou para o hash/topo). */
  restore(hash: string): void
  /** Vai para o elemento do hash, ou para o topo. */
  toHash(hash: string): void
}

export function createScrollMemory(): ScrollMemory {
  const positions = new Map(readSaved())
  let key = ''
  let stopWaiting = () => {}

  window.history.scrollRestoration = 'manual'
  window.addEventListener('scroll', () => positions.set(key, window.scrollY), { passive: true })
  window.addEventListener('pagehide', () => {
    // Num F5, ou voltando de outro site, quem restaura é o navegador.
    window.history.scrollRestoration = 'auto'
    try {
      window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify([...positions].slice(-MAX_ENTRIES)))
    } catch {
      /* armazenamento bloqueado: só perde a posição */
    }
  })
  window.addEventListener('pageshow', () => {
    window.history.scrollRestoration = 'manual'
  })

  const scrollTo = (top: number) => window.scrollTo({ top, behavior: 'instant' })

  /** Tenta agora e a cada vez que a página cresce, até conseguir ou o usuário rolar. */
  function scrollWhenReady(attempt: () => boolean): void {
    stopWaiting()
    if (attempt()) return
    const observer = new ResizeObserver(() => {
      if (attempt()) stopWaiting()
    })
    const timer = setTimeout(() => stopWaiting(), WAIT_MS)
    const gestures = ['wheel', 'touchstart', 'keydown', 'pointerdown'] as const
    const onGesture = () => stopWaiting()
    stopWaiting = () => {
      observer.disconnect()
      clearTimeout(timer)
      for (const name of gestures) window.removeEventListener(name, onGesture)
      stopWaiting = () => {}
    }
    for (const name of gestures) window.addEventListener(name, onGesture, { passive: true })
    observer.observe(document.body)
  }

  function toHash(hash: string): void {
    stopWaiting()
    scrollTo(0)
    if (!hash) return
    let id = hash.slice(1)
    try {
      id = decodeURIComponent(id)
    } catch {
      /* hash malformado: usa como veio */
    }
    scrollWhenReady(() => {
      const element = document.getElementById(id)
      element?.scrollIntoView({ behavior: 'instant' })
      return element !== null
    })
  }

  return {
    enter(next) {
      key = next
    },
    toHash,
    restore(hash) {
      const top = positions.get(key)
      if (top === undefined) return toHash(hash)
      scrollWhenReady(() => {
        scrollTo(top)
        return Math.abs(window.scrollY - top) < 2
      })
    },
  }
}
