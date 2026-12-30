import type { CacheDriver } from '@server/cache/contracts'
import { KeyedQueue } from '@server/cache/KeyedQueue'

/** Guards são criados a cada pedido: a fila precisa ser a mesma para todos. */
const queue = new KeyedQueue()

export interface UserList {
  cache: CacheDriver
  /** Onde fica a lista de ids do usuário. */
  key: string
  /** Onde fica cada sessão ou token da lista. */
  entryKey: (id: string) => string
}

/**
 * Anota a sessão ou o token novo do usuário, esquece os que já venceram e devolve os mais antigos
 * que passaram de `max` (0 = sem teto), para quem chamou encerrar.
 */
export function addToUserList(list: UserList, id: string, max: number, ttlSeconds?: number): Promise<string[]> {
  const { cache, key, entryKey } = list
  return queue.run(key, async () => {
    const known = (await cache.get<string[]>(key)) ?? []
    const valid = await Promise.all(known.map((old) => cache.has(entryKey(old))))
    const ids = [...known.filter((_, i) => valid[i]), id]
    const excess = max > 0 ? ids.splice(0, Math.max(0, ids.length - max)) : []
    await cache.set(key, ids, ttlSeconds)
    return excess
  })
}

/** Esvazia a lista e devolve o que havia nela. */
export function takeUserList({ cache, key }: UserList): Promise<string[]> {
  return queue.run(key, async () => {
    const ids = (await cache.get<string[]>(key)) ?? []
    await cache.delete(key)
    return ids
  })
}
