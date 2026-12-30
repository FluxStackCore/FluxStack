// Tests for the driver OPTIMIZATIONS (perf + reliability): async I/O, atomic
// writes, LRU cap, hash reuse, corruption recovery. The contract suite in
// drivers.test.ts is the safety net; here we pin the new guarantees.
import { describe, it, expect, afterEach, beforeEach } from 'vitest'
import { join } from 'path'
import { rmSync, writeFileSync, readdirSync } from 'fs'
import { estimateBytes } from '@app/server/cache/LruMap'
import { MemoryCacheDriver } from '@app/server/cache/MemoryDriver'
import { FileCacheDriver } from '@app/server/cache/FileDriver'
import { HybridCacheDriver } from '@app/server/cache/HybridDriver'

const TMP = join(process.cwd(), '.cache', `opt-${process.pid}`)
afterEach(() => {
  try {
    rmSync(TMP, { recursive: true, force: true })
  } catch {}
})

describe('MemoryCacheDriver — LRU cap (anti-DoS)', () => {
  it('evicts least-recently-used beyond maxEntries', async () => {
    const d = new MemoryCacheDriver({ maxEntries: 2 })
    await d.set('a', 1)
    await d.set('b', 2)
    await d.get('a') // touch 'a' → 'b' becomes LRU
    await d.set('c', 3) // over cap → evict LRU ('b')
    expect(await d.get('a')).toBe(1)
    expect(await d.get('b')).toBeNull() // evicted
    expect(await d.get('c')).toBe(3)
  })

  it('maxEntries: 0 means unlimited', async () => {
    const d = new MemoryCacheDriver({ maxEntries: 0 })
    for (let i = 0; i < 50; i++) await d.set(`k${i}`, i)
    expect(await d.get('k0')).toBe(0)
    expect(await d.get('k49')).toBe(49)
  })

  it('backwards-compatible: constructor still accepts a number (gcIntervalMs)', async () => {
    const d = new MemoryCacheDriver(120_000)
    await d.set('k', 'v')
    expect(await d.get('k')).toBe('v')
  })

  it('has() does not reorder LRU (read-only existence check)', async () => {
    const d = new MemoryCacheDriver({ maxEntries: 2 })
    await d.set('a', 1)
    await d.set('b', 2)
    await d.has('a') // must NOT make 'a' recent
    await d.set('c', 3) // 'a' is still LRU → evicted
    expect(await d.get('a')).toBeNull()
    expect(await d.get('b')).toBe(2)
  })

  it('increment preserves TTL', async () => {
    const d = new MemoryCacheDriver()
    await d.set('n', 5, 60)
    expect(await d.increment('n')).toBe(6)
    expect(await d.get('n')).toBe(6) // ainda presente (TTL preservado)
  })
})

describe('teto de bytes', () => {
  const page = 'x'.repeat(1000) // ~2 KB em memória

  it('memória: sai a entrada usada há mais tempo', async () => {
    const d = new MemoryCacheDriver({ maxBytes: 10_000 })
    await d.set('fica', page)
    for (let i = 0; i < 50; i++) {
      await d.set(`p${i}`, page)
      await d.get('fica')
    }
    expect(d.size).toBe(4)
    expect(await d.get('fica')).toBe(page)
    expect(await d.get('p0')).toBeNull()
  })
  it('uma entrada maior que o teto não é guardada nem tira as outras', async () => {
    const d = new MemoryCacheDriver({ maxBytes: 10_000 })
    await d.set('a', page)
    await d.set('b', 'antigo')
    await d.set('b', 'x'.repeat(20_000))
    expect(await d.get('a')).toBe(page)
    expect(await d.get('b')).toBeNull() // o valor antigo também não vale mais
  })
  it('regravar, apagar e vencer devolvem o espaço', async () => {
    const d = new MemoryCacheDriver({ maxBytes: 10_000 })
    for (let i = 0; i < 100; i++) await d.set('mesma', page)
    await d.set('outra', page)
    for (let i = 0; i < 100; i++) {
      await d.set('vai', page)
      await d.delete('vai')
    }
    await d.flush()
    for (const key of ['a', 'b', 'c', 'd']) await d.set(key, page)
    expect(d.size).toBe(4)
  })
  it('0 = sem teto', async () => {
    const d = new MemoryCacheDriver({ maxBytes: 0 })
    await d.set('k', 'x'.repeat(1_000_000))
    expect(await d.has('k')).toBe(true)
  })
  it('janela quente do híbrido: o que não cabe é lido do disco', async () => {
    const d = new HybridCacheDriver({ dir: TMP, hotMaxBytes: 5000 })
    for (let i = 0; i < 10; i++) await d.set(`p${i}`, page)
    expect(d.hotCount).toBe(2)
    await d.set('grande', 'x'.repeat(9000))
    expect(d.hotCount).toBe(2)
    expect(await d.get('p0')).toBe(page)
    expect(await d.get('grande')).toHaveLength(9000)
    d.destroy()
  })
  it('estimativa: objetos por dentro, binário, e ciclo não prende', () => {
    expect(estimateBytes({ html: page })).toBeGreaterThan(2000)
    expect(estimateBytes([[page], new Map([['a', page]]), new Set([page])])).toBeGreaterThan(6000)
    expect(estimateBytes({ data: new Uint8Array(5000) })).toBeGreaterThan(5000)
    const self: Record<string, unknown> = {}
    self.self = self
    expect(estimateBytes(self)).toBeLessThan(200)
    const list = Array.from({ length: 10_000 }, () => ({ text: page }))
    expect(estimateBytes(list) / 20_000_000).toBeCloseTo(1, 0)
    let chain: unknown = null
    for (let i = 0; i < 100_000; i++) chain = { chain }
    expect(estimateBytes(chain)).toBeGreaterThan(0)
  })
})

describe('FileCacheDriver — reliability', () => {
  let d: FileCacheDriver
  beforeEach(() => {
    d = new FileCacheDriver({ dir: TMP })
  })

  it('atomic write: no .tmp files left after set', async () => {
    await d.set('k', { v: 1 })
    const leftovers = readdirSync(TMP).filter((f) => f.endsWith('.tmp'))
    expect(leftovers).toHaveLength(0)
  })

  it('recovers from a corrupt cache file (treats as miss + cleans up)', async () => {
    await d.set('k', { v: 1 })
    // Corrupt the stored file.
    const file = readdirSync(TMP).find((f) => f.endsWith('.json'))!
    writeFileSync(join(TMP, file), 'not json{{{')
    expect(await d.get('k')).toBeNull() // miss, no throw
  })

  it('uses async I/O (set/get return promises that resolve)', async () => {
    const p = d.set('k', 1)
    expect(p).toBeInstanceOf(Promise)
    await p
    expect(await d.get('k')).toBe(1)
  })
})

describe('HybridCacheDriver — reliability', () => {
  let d: HybridCacheDriver
  beforeEach(() => {
    d = new HybridCacheDriver({ dir: TMP })
  })
  afterEach(() => d.destroy())

  it('atomic write: no .tmp files left', async () => {
    await d.set('k', { v: 1 })
    expect(readdirSync(TMP).filter((f) => f.endsWith('.tmp'))).toHaveLength(0)
  })

  it('recovers from a corrupt file and drops it from index', async () => {
    await d.set('k', { v: 1 })
    const file = readdirSync(TMP).find((f) => f.endsWith('.json'))!
    // Evict from hot window so the read goes to disk.
    ;(d as any).hot.clear()
    writeFileSync(join(TMP, file), '###corrupt')
    expect(await d.get('k')).toBeNull()
    expect(d.indexSize).toBe(0) // dropped
  })

  it('has() fast-path uses index/hot without touching disk', async () => {
    await d.set('k', 'v') // warms hot
    expect(await d.has('k')).toBe(true)
    expect(await d.has('missing')).toBe(false)
  })
})
