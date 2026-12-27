/**
 * Texto ↔ valor, para o cache de dados. Vai além do JSON (Date, Map, Set, bigint,
 * undefined, NaN) para o valor lido ter o mesmo tipo em qualquer driver, e RECUSA
 * o que não sabe guardar: virar `{}` em silêncio misturaria chaves diferentes.
 */
type Json = string | number | boolean | null | Json[] | { [key: string]: Json }

/** Marca de um valor que o JSON não representa: `{ $: tipo, v: conteúdo }`. */
const TAG = '$'
const special = (type: string, v: Json = null): Json => ({ [TAG]: type, v })

function toJson(value: unknown, parents: object[], sortKeys: boolean): Json {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value
  if (value === undefined) return special('undefined')
  if (typeof value === 'number') return Number.isFinite(value) ? value : special('number', String(value))
  if (typeof value === 'bigint') return special('bigint', String(value))
  if (typeof value !== 'object') throw new TypeError(`valor do tipo ${typeof value} não pode ser guardado`)
  if (parents.includes(value)) throw new TypeError('objeto com referência circular não pode ser guardado')

  const inside = [...parents, value]
  const nested = (v: unknown) => toJson(v, inside, sortKeys)
  if (Array.isArray(value)) return Array.from(value, nested)
  if (value instanceof Date) return special('date', nested(value.getTime()))
  if (value instanceof Map)
    return special(
      'map',
      Array.from(value, ([k, v]) => [nested(k), nested(v)]),
    )
  if (value instanceof Set) return special('set', Array.from(value, nested))

  const proto: unknown = Object.getPrototypeOf(value)
  // `constructor.name` cobre objetos criados em outro contexto (vm, vitest).
  if (proto !== null && proto !== Object.prototype && value.constructor?.name !== 'Object') {
    throw new TypeError(`${value.constructor?.name || 'objeto'} não pode ser guardado; converta para um objeto simples`)
  }
  const entries = Object.entries(value).map(([k, v]): [string, Json] => [k, nested(v)])
  if (sortKeys) entries.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
  return TAG in value ? special('object', entries) : Object.fromEntries(entries)
}

function fromJson(json: Json): unknown {
  if (json === null || typeof json !== 'object') return json
  if (Array.isArray(json)) return json.map(fromJson)
  if (!(TAG in json)) return Object.fromEntries(Object.entries(json).map(([k, v]) => [k, fromJson(v)]))
  const content = json.v ?? null
  const pairs = () => (content as [Json, Json][]).map(([k, v]): [unknown, unknown] => [fromJson(k), fromJson(v)])
  switch (json[TAG]) {
    case 'undefined':
      return undefined
    case 'number':
      return Number(content)
    case 'bigint':
      return BigInt(content as string)
    case 'date':
      return new Date(fromJson(content) as number)
    case 'map':
      return new Map(pairs())
    case 'set':
      return new Set((content as Json[]).map(fromJson))
    default:
      return Object.fromEntries(pairs() as [string, unknown][])
  }
}

export function serialize(value: unknown): string {
  return JSON.stringify(toJson(value, [], false))
}

/** Igual ao serialize, mas `{a, b}` e `{b, a}` dão o mesmo texto (para chaves). */
export function stableKey(value: unknown): string {
  return JSON.stringify(toJson(value, [], true))
}

export function deserialize(text: string): unknown {
  return fromJson(JSON.parse(text) as Json)
}
