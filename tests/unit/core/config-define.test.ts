// Campo com valor padrão nunca é `undefined`: nem no tipo, nem em execução.
import { afterEach, describe, expect, it } from 'vitest'
import { config, defineConfig, defineNestedConfig, defineReactiveConfig } from '@core/config/define'

type Equal<A, B> = (<G>() => G extends A ? 1 : 2) extends (<G>() => G extends B ? 1 : 2) ? true : false
type Expect<T extends true> = T

const schema = {
  port: config.number('T_DEFINE_PORT', 3000),
  name: config.string('T_DEFINE_NAME', 'app'),
  debug: config.boolean('T_DEFINE_DEBUG', false),
  origins: config.array('T_DEFINE_ORIGINS', ['*']),
  mode: config.enum('T_DEFINE_MODE', ['a', 'b'] as const, 'a'),
  key: config.string('T_DEFINE_KEY', '', true),
  secret: config.string('T_DEFINE_SECRET'),
  limit: config.number('T_DEFINE_LIMIT'),
} as const

type Schema = Omit<typeof schema, 'key'>
type Loaded = ReturnType<typeof defineConfig<Schema>>
type _port = Expect<Equal<Loaded['port'], number>>
type _name = Expect<Equal<Loaded['name'], string>>
type _debug = Expect<Equal<Loaded['debug'], boolean>>
type _origins = Expect<Equal<Loaded['origins'], string[]>>
type _mode = Expect<Equal<Loaded['mode'], 'a' | 'b'>>
type _secret = Expect<Equal<Loaded['secret'], string | undefined>>
type _limit = Expect<Equal<Loaded['limit'], number | undefined>>

const { key: _key, ...optional } = schema

describe('core/config/define', () => {
  afterEach(() => {
    delete process.env.T_DEFINE_PORT
    delete process.env.T_DEFINE_LIMIT
  })

  it('usa o padrão quando a variável não existe', () => {
    const loaded = defineConfig(optional)
    expect(loaded).toMatchObject({ port: 3000, name: 'app', debug: false, origins: ['*'], mode: 'a' })
    expect(loaded.secret).toBeUndefined()
    const nested = defineNestedConfig({ server: { port: schema.port } })
    const port: number = nested.server.port
    expect(port).toBe(3000)
    const reactive = defineReactiveConfig({ port: schema.port })
    const live: number = reactive.values.port
    expect(live).toBe(3000)
  })

  it('lê o número da variável', () => {
    process.env.T_DEFINE_PORT = '8080'
    expect(defineConfig({ port: schema.port }).port).toBe(8080)
  })

  it('número inválido falha na partida, dizendo a variável (antes virava undefined calado)', () => {
    process.env.T_DEFINE_PORT = 'abc'
    expect(() => defineConfig({ port: schema.port })).toThrow(/T_DEFINE_PORT/)
    process.env.T_DEFINE_LIMIT = '10x'
    expect(() => defineConfig({ limit: schema.limit })).toThrow(/T_DEFINE_LIMIT/)
  })
})
