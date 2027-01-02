// O build importa as páginas sem o endereço do banco: importar não pode falhar, só usar.
import { spawnSync } from 'node:child_process'
import { expect, it } from 'vitest'

const run = (code: string) => {
  const { stdout, stderr } = spawnSync('bun', ['-e', code], {
    env: { ...process.env, DATABASE_URL: '', NODE_ENV: 'production' },
    encoding: 'utf8',
  })
  return stdout + stderr
}
const MISSING = 'DATABASE_URL não está definida'

it('sem DATABASE_URL: importa a fila e as contas; consultar ou ligar o servidor diz o que falta', () => {
  const output = run(`
    await import('@server/db/postgres/accounts')
    const { PostgresJobStore } = await import('@server/db/postgres/jobs')
    const { migrate, sql } = await import('@server/db/postgres')
    new PostgresJobStore()
    console.log('importou')
    const said = async (run) => { try { await run(); return 'passou' } catch (error) { return error.message } }
    console.log('consulta:', await said(() => sql\`SELECT 1\`))
    console.log('transação:', await said(() => sql.begin(() => {})))
    console.log('ligar:', await said(migrate))
    process.exit(0)`)
  expect(output).toContain('importou')
  for (const use of ['consulta', 'transação', 'ligar']) expect(output).toContain(`${use}: ${MISSING}`)
}, 30_000)
