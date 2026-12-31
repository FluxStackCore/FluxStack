/**
 * O banco dos testes de um projeto `--db postgres`: nunca o do desenvolvimento, e novo a cada `bun test`.
 *
 *   await prepareTestDatabase()   // em tests/setup.ts, antes de qualquer import do app
 *
 * O nome é o do banco de `DATABASE_URL` com `_test` no fim (`app` → `app_test`), sempre: ele é apagado, e o que está em
 * `DATABASE_URL` pode ter dados de alguém. Duas execuções ao mesmo tempo no mesmo servidor disputam o mesmo banco.
 */
import { SQL } from 'bun'

const reason = (error: unknown) => (error instanceof Error ? error.message : String(error))

const quoted = (name: string) => `"${name.replaceAll('"', '""')}"`

/** Aponta `DATABASE_URL` para o banco dos testes, criado vazio. Devolve o endereço dele. */
export async function prepareTestDatabase(env: Record<string, string | undefined> = process.env): Promise<string> {
  const given = env.DATABASE_URL
  if (!given) {
    throw new Error(
      'Os testes usam o Postgres de DATABASE_URL, que não está definida. No .env: DATABASE_URL=postgres://usuario:senha@localhost:5432/banco',
    )
  }
  const url = new URL(given)
  const base = decodeURIComponent(url.pathname.slice(1))
  const name = `${base}_test`
  // O Postgres corta o nome, e o cortado poderia ser o do próprio banco de desenvolvimento.
  if (Buffer.byteLength(name) > 63) {
    throw new Error(`O nome do banco é comprido demais: com _test no fim, "${name}" passa de 63 letras.`)
  }
  const where = `${url.hostname}:${url.port || 5432}`

  // Criar e apagar bancos se faz de dentro de outro: o do desenvolvimento.
  const admin = new SQL(url.href, { max: 1 })
  try {
    await admin`SELECT 1`
  } catch (error) {
    throw new Error(
      `O Postgres dos testes não respondeu em ${where}: ${reason(error)}. Ligue-o (\`bun run db:up\` liga o do docker-compose.dev.yml) ou corrija DATABASE_URL.`,
    )
  }
  try {
    await admin.unsafe(`DROP DATABASE IF EXISTS ${quoted(name)} WITH (FORCE)`)
    await admin.unsafe(`CREATE DATABASE ${quoted(name)}`)
  } catch (error) {
    throw new Error(
      `Não foi possível criar o banco dos testes "${name}" em ${where}: ${reason(error)}. O usuário de DATABASE_URL precisa poder criar bancos (o do docker-compose.dev.yml pode).`,
    )
  } finally {
    await admin.close()
  }

  url.pathname = `/${encodeURIComponent(name)}`
  env.DATABASE_URL = url.href
  return url.href
}
