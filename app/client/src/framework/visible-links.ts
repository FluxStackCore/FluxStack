// Avisa o roteador dos links que ficam na tela por um instante. Um observador só para todos.
import { nearby } from './navigation'

/** Rolar por cima de um link não conta. */
const SETTLE_MS = 300

const links = new Map<Element, { href: string; timer?: ReturnType<typeof setTimeout> }>()
let observer: IntersectionObserver | undefined

function onChange(changes: IntersectionObserverEntry[]): void {
  for (const { target, isIntersecting } of changes) {
    const link = links.get(target)
    if (!link) continue
    clearTimeout(link.timer)
    if (isIntersecting) link.timer = setTimeout(() => nearby(link.href, true), SETTLE_MS)
    else nearby(link.href, false)
  }
}

/** Acompanha o link até a função devolvida ser chamada. */
export function watchLink(element: Element, href: string): () => void {
  links.set(element, { href })
  const start = () => {
    if (!links.has(element)) return
    observer ??= new IntersectionObserver(onChange)
    observer.observe(element)
  }
  // A página que a pessoa abriu vem primeiro.
  if (document.readyState === 'complete') start()
  else window.addEventListener('load', start, { once: true })
  return () => {
    clearTimeout(links.get(element)?.timer)
    links.delete(element)
    observer?.unobserve(element)
    window.removeEventListener('load', start)
  }
}
