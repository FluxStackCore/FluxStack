// Cópias das páginas cujos links estão na tela, pedidas com calma antes de qualquer clique.
//
// Só interessa o que o servidor já tem pronto: ele responde vazio, sem montar nada, a página pessoal
// ou sem cópia guardada. O que chega fica fechado: só o clique (ou o mouse no link) o abre e, com
// isso, baixa o JavaScript da página.
import type { Loaded } from './router'

export type OpenPage = () => Promise<Loaded>

const MAX_AGE_MS = 120_000
const MAX_AT_ONCE = 2
/** Por página visitada: uma lista enorme de links não vira uma enxurrada de pedidos. */
const MAX_PER_VIEW = 10
const MAX_KEPT = 30

export class NearbyPages {
  private readonly wanted = new Set<string>()
  /** `null`: pedida e sem cópia (ou ainda chegando). Não pede de novo até vencer. */
  private copies = new Map<string, { open: OpenPage | null; expiresAt: number }>()
  private running = 0
  private left = MAX_PER_VIEW

  constructor(private readonly fetchCopy: (rscUrl: string) => Promise<OpenPage | null>) {}

  /** O link entrou na tela, ou saiu antes de a página ser pedida. */
  set(rscUrl: string, visible: boolean): void {
    if (!visible) this.wanted.delete(rscUrl)
    else if ((this.copies.get(rscUrl)?.expiresAt ?? 0) <= Date.now()) this.wanted.add(rscUrl)
    this.next()
  }

  /** Entrega (e esquece) a cópia pronta. Uma que ainda está chegando não vale a espera. */
  take(rscUrl: string): OpenPage | undefined {
    this.wanted.delete(rscUrl)
    const copy = this.copies.get(rscUrl)
    if (!copy?.open) return undefined
    this.copies.delete(rscUrl)
    return copy.expiresAt > Date.now() ? copy.open : undefined
  }

  /** Outra página na tela: o limite recomeça. */
  newView(): void {
    this.left = MAX_PER_VIEW
    this.next()
  }

  /** O que foi buscado não vale mais: alguém entrou ou saiu, ou uma ação mudou os dados. */
  clear(): void {
    this.copies = new Map()
    this.wanted.clear()
  }

  private next(): void {
    for (const rscUrl of this.wanted) {
      if (this.running >= MAX_AT_ONCE || this.left <= 0) return
      this.wanted.delete(rscUrl)
      this.running++
      this.left--
      const { copies } = this // um `clear()` no meio descarta também o que está chegando
      const entry = { open: null as OpenPage | null, expiresAt: Date.now() + MAX_AGE_MS }
      copies.set(rscUrl, entry)
      const [oldest] = copies.keys()
      if (copies.size > MAX_KEPT && oldest !== undefined) copies.delete(oldest)
      void this.fetchCopy(rscUrl)
        .then((open) => {
          entry.open = open
        })
        .catch(() => {}) // sem rede: o clique busca do jeito normal
        .finally(() => {
          this.running--
          this.next()
        })
    }
  }
}
