// Páginas buscadas antes do clique. Cada uma serve a UMA navegação, e por pouco
// tempo: conteúdo velho na tela seria pior que esperar.
import type { Loaded } from './router'

const MAX_AGE_MS = 30_000
const MAX_ENTRIES = 20

export class PrefetchCache {
  private readonly entries = new Map<string, { page: Promise<Loaded>; expiresAt: number }>()

  constructor(private readonly load: (rscUrl: string) => Promise<Loaded>) {}

  /** Busca, se já não houver uma cópia recente ou um pedido em andamento. */
  add(rscUrl: string, load = this.load): void {
    if (this.find(rscUrl)) return
    const entry = { page: load(rscUrl), expiresAt: Date.now() + MAX_AGE_MS }
    // Falhou: a navegação tenta de novo por conta própria.
    entry.page.catch(() => {
      if (this.entries.get(rscUrl) === entry) this.entries.delete(rscUrl)
    })
    this.entries.set(rscUrl, entry)
    const [oldest] = this.entries.keys()
    if (this.entries.size > MAX_ENTRIES && oldest !== undefined) this.entries.delete(oldest)
  }

  /** Entrega (e esquece) a página, pronta ou ainda chegando. */
  take(rscUrl: string): Promise<Loaded> | undefined {
    const entry = this.find(rscUrl)
    this.entries.delete(rscUrl)
    return entry?.page
  }

  clear(): void {
    this.entries.clear()
  }

  private find(rscUrl: string) {
    const entry = this.entries.get(rscUrl)
    if (entry && entry.expiresAt > Date.now()) return entry
    this.entries.delete(rscUrl)
    return undefined
  }
}
