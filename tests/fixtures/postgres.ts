// O Postgres dos testes: `TEST_DATABASE_URL` aponta para um servidor em que o usuário pode criar bancos.
//   docker run -d --name fluxstack-test-postgres -e POSTGRES_PASSWORD=teste -p 15432:5432 postgres:16-alpine
//   TEST_DATABASE_URL=postgres://postgres:teste@127.0.0.1:15432/postgres bunx vitest run tests/integration/db
// Sem a variável, os testes do Postgres são pulados na máquina do dev. No CI ela é obrigatória: é o teste de contrato
// que impede as duas variantes de app/server/db de divergirem.
import { execFileSync } from 'child_process'
import { expect, it } from 'vitest'

const address = process.env.TEST_DATABASE_URL

export const itPostgres = it.skipIf(!address)

/** Um teste por arquivo que usa o Postgres: no CI, falta do banco é falha, e não teste pulado. */
export function postgresIsRequiredInCi(): void {
  it('no CI, os testes do Postgres rodam', () => {
    if (process.env.CI) expect(address, 'TEST_DATABASE_URL não está definida').toBeTruthy()
  })
}

const admin = (...args: string[]) =>
  execFileSync('bun', ['tests/fixtures/postgres-admin.ts', ...args], { encoding: 'utf-8' }).trim()

const created: string[] = []

/** Um banco vazio, e o endereço dele. */
export function freshDatabase(): string {
  const url = admin('cria')
  created.push(new URL(url).pathname.slice(1))
  return url
}

/** Para o `afterAll`. */
export function dropDatabases(): void {
  if (created.length > 0) admin('apaga', ...created.splice(0))
}

export const query = <T = Record<string, unknown>>(url: string, text: string): T[] =>
  JSON.parse(admin('consulta', url, text)) as T[]
