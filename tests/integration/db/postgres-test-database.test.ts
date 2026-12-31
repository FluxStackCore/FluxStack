// O banco dos testes de um projeto `--db postgres` (core/testing/postgres.ts): separado do desenvolvimento e novo a cada execução.
import { spawnSync } from 'child_process'
import { afterAll, expect } from 'vitest'
import { dropDatabases, freshDatabase, itPostgres, postgresIsRequiredInCi, query } from '../../fixtures/postgres'

const extra: string[] = []
afterAll(() => {
  const admin = process.env.TEST_DATABASE_URL
  if (admin) for (const name of extra) query(admin, `DROP DATABASE IF EXISTS ${name} WITH (FORCE)`)
  dropDatabases()
})
postgresIsRequiredInCi()

function prepare(url: string | undefined) {
  const { DATABASE_URL: _, ...env } = process.env
  const child = spawnSync('bun', ['tests/fixtures/postgres-test-database.ts'], {
    env: { ...env, NODE_ENV: 'test', ...(url ? { DATABASE_URL: url } : {}) },
    encoding: 'utf-8',
  })
  return {
    ...(JSON.parse(child.stdout.trim().split('\n').at(-1) || '{}') as Record<string, unknown>),
    status: child.status,
  }
}

itPostgres(
  'usa o banco com _test no nome, vazio a cada execução, e não toca no do desenvolvimento',
  () => {
    const dev = freshDatabase()
    const name = new URL(dev).pathname.slice(1)
    extra.push(`${name}_test`)
    query(dev, 'CREATE TABLE do_dev (id INTEGER)')

    const expected = { banco: `/${name}_test`, noAmbiente: true, mudou: true, sobra: false, status: 0 }
    expect(prepare(dev)).toEqual(expected)
    // A segunda execução não encontra a tabela que a primeira deixou.
    expect(prepare(dev)).toEqual(expected)
    expect(
      query(dev, "SELECT to_regclass('do_dev') IS NOT NULL AS dev, to_regclass('sobra') IS NOT NULL AS sobra"),
    ).toEqual([{ dev: true, sobra: false }])

    // Um banco de desenvolvimento que já se chama assim também não é tocado.
    const own = dev.replace(name, `${name}_test`)
    query(own, 'CREATE TABLE do_dev (id INTEGER)')
    extra.push(`${name}_test_test`)
    expect(prepare(own)).toEqual({ ...expected, banco: `/${name}_test_test` })
    expect(query(own, "SELECT to_regclass('do_dev') IS NOT NULL AS dev")).toEqual([{ dev: true }])
  },
  60_000,
)

itPostgres(
  'banco fora do ar, sem permissão ou sem DATABASE_URL: o erro diz o que fazer, sem a senha',
  () => {
    const down = new URL(freshDatabase())
    down.port = '9'
    down.password = 'senha-do-teste'
    const refused = prepare(down.href)
    expect(refused.status).toBe(1)
    expect(refused.error).toMatch(/^O Postgres dos testes não respondeu em [\w.]+:9: .+bun run db:up/)
    expect(JSON.stringify(refused)).not.toContain('senha-do-teste')

    const url = freshDatabase()
    query(url, "DROP ROLE IF EXISTS sem_criar; CREATE ROLE sem_criar LOGIN PASSWORD 'x'")
    const weak = new URL(url)
    weak.username = 'sem_criar'
    weak.password = 'x'
    expect(prepare(weak.href).error).toMatch(
      /^Não foi possível criar o banco dos testes "fluxstack_teste_\w+_test" em .+precisa poder criar bancos/,
    )

    // O Postgres corta nomes em 63 letras: cortado, o banco dos testes seria o do desenvolvimento.
    expect(prepare(url.replace(/[^/]+$/, 'a'.repeat(60))).error).toMatch(/nome do banco é comprido demais/)

    expect(prepare(undefined).error).toMatch(/DATABASE_URL, que não está definida/)
  },
  60_000,
)
