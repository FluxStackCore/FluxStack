/**
 * Map com teto de entradas e de bytes: ao passar de um deles, sai o que foi usado há mais tempo.
 * 0 = sem teto. O que sozinho já passa do teto de bytes não é guardado, e o resto fica.
 */
export class LruMap<V> {
  private items = new Map<string, { value: V; bytes: number }>()
  private bytes = 0

  constructor(
    private readonly maxEntries: number,
    private readonly maxBytes: number,
  ) {}

  get size(): number {
    return this.items.size
  }

  has(key: string): boolean {
    return this.items.has(key)
  }

  /** Lê sem contar como uso. */
  peek(key: string): V | undefined {
    return this.items.get(key)?.value
  }

  get(key: string): V | undefined {
    const item = this.items.get(key)
    if (!item) return undefined
    this.items.delete(key) // reinsere no fim: é a usada mais recentemente
    this.items.set(key, item)
    return item.value
  }

  set(key: string, value: V): void {
    this.delete(key)
    const bytes = this.maxBytes > 0 ? estimateBytes(key) + estimateBytes(value) : 0
    if (bytes > this.maxBytes) return
    this.items.set(key, { value, bytes })
    this.bytes += bytes
    for (const oldest of this.items.keys()) {
      const full = (this.maxEntries > 0 && this.items.size > this.maxEntries) || this.bytes > this.maxBytes
      if (!full) break
      this.delete(oldest)
    }
  }

  delete(key: string): boolean {
    const item = this.items.get(key)
    if (!item) return false
    this.bytes -= item.bytes
    return this.items.delete(key)
  }

  clear(): void {
    this.items.clear()
    this.bytes = 0
  }

  keys(): IterableIterator<string> {
    return this.items.keys()
  }
}

/** Itens olhados em cada lista ou objeto: os demais contam pela média destes. */
const SAMPLE = 100
/** Mais fundo que isso não conta (listas encadeadas). */
const MAX_DEPTH = 50

/**
 * Tamanho aproximado na memória, sem serializar: texto e binário informam o seu de graça (uma página
 * de 1 MB custa o mesmo que uma de 1 KB), e de listas e objetos grandes se olha uma amostra.
 */
export function estimateBytes(value: unknown, seen = new Set<object>(), depth = 0): number {
  if (typeof value === 'string') return 16 + value.length * 2
  if (typeof value !== 'object' || value === null) return 8
  if (seen.has(value) || depth > MAX_DEPTH) return 0
  seen.add(value)
  if (value instanceof ArrayBuffer || ArrayBuffer.isView(value)) return 16 + value.byteLength

  const inside: unknown[] = Array.isArray(value)
    ? value
    : value instanceof Map || value instanceof Set
      ? [...value]
      : Object.entries(value)
  const step = Math.max(1, inside.length / SAMPLE)
  let bytes = 0
  for (let i = 0; i < inside.length; i += step) bytes += estimateBytes(inside[Math.floor(i)], seen, depth + 1)
  return 16 + bytes * step
}
