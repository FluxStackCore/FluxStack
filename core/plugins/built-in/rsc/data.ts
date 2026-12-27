/**
 * Cache de DADO, ligado às mesmas tags das páginas.
 *
 *   import { cached } from '@server/cache'
 *
 *   export const getPost = cached(
 *     (slug: string) => db.query.posts.findFirst({ where: eq(posts.slug, slug) }),
 *     { key: 'post', tags: (slug) => ['posts', `post:${slug}`] },
 *   )
 *
 * `revalidateTag('posts')` descarta o dado e toda página que o usou, mesmo que a
 * página não declare a tag. Prazo: com `tags` não vence; sem `tags` nem
 * `revalidate`, o mesmo padrão das páginas (RSC_CACHE_TTL).
 *
 * O resultado é COMPARTILHADO por todos os visitantes. Dado de uma pessoa: passe o
 * id dela como argumento (os argumentos entram na chave) e nunca o capture de fora
 * da função. Defina no topo do módulo; assim não há o que capturar.
 */
import { createHash, randomUUID } from 'crypto'
import { pageCacheRegistry } from './revalidate'
import { currentScope } from './scope'
import { deserialize, serialize, stableKey } from './serialize'

export interface CachedOptions<Args extends unknown[]> {
  /** Nome do dado, único no app. */
  key: string
  /** O que descarta o dado, via `revalidateTag(tag)`. */
  tags?: string[] | ((...args: Args) => string[])
  /** Prazo em segundos. */
  revalidate?: number
}

const warned = new Set<string>()

/** Escolhe a chave e as tags de uma chamada; compartilhado com `cachedComponent`. */
export function cacheEntryFor<Args extends unknown[]>(source: string, options: CachedOptions<Args>) {
  const { key, tags = [], revalidate } = options
  if (!key) throw new Error('cached(): informe `key`')
  if (revalidate !== undefined && !(revalidate > 0)) {
    throw new Error(`cached('${key}'): \`revalidate\` deve ser maior que zero`)
  }
  if (currentScope() && !warned.has(key)) {
    warned.add(key)
    console.warn(
      `[cache] cached('${key}') foi criado durante um render. Defina no topo do módulo: ` +
        'variáveis capturadas não entram na chave e o dado de uma pessoa pode aparecer para outra.',
    )
  }
  // Em dev, salvar o arquivo recria a função: o dado calculado pelo código antigo não vale mais.
  const instance = randomUUID()

  return (args: Args) => {
    let argsKey: string
    try {
      argsKey = stableKey(args)
    } catch (err) {
      throw new TypeError(`cached('${key}'): argumento inválido: ${err instanceof Error ? err.message : String(err)}`, {
        cause: err,
      })
    }
    const version = pageCacheRegistry.isDev ? instance : source
    return {
      id: `${key}:${createHash('sha256').update(`${version}\0${argsKey}`).digest('hex')}`,
      tags: typeof tags === 'function' ? tags(...args) : tags,
      revalidate,
    }
  }
}

/** Guarda o resultado de `fn` por argumentos. Ver o topo do arquivo. */
export function cached<Args extends unknown[], Result>(
  fn: (...args: Args) => Promise<Result> | Result,
  options: CachedOptions<Args>,
): (...args: Args) => Promise<Result> {
  const entryFor = cacheEntryFor(fn.toString(), options)

  return async (...args) => {
    const text = await pageCacheRegistry.data(entryFor(args), async () => {
      const value = await fn(...args)
      try {
        return serialize(value)
      } catch (err) {
        throw new TypeError(`cached('${options.key}'): ${err instanceof Error ? err.message : String(err)}`, {
          cause: err,
        })
      }
    })
    // Cada chamada recebe a própria cópia: alterar o objeto não estraga o guardado.
    return deserialize(text) as Result
  }
}
