// Roda no Bun, chamado por tests/fixtures/postgres.ts: os bancos dos testes, no Postgres de TEST_DATABASE_URL.
//   cria                → cria um banco vazio e escreve o endereço dele
//   apaga <nome>...     → apaga os bancos, mesmo com conexões abertas
//   consulta <url> <sql> → escreve as linhas em JSON
import { SQL } from 'bun'

const [command, ...args] = process.argv.slice(2)
const address = process.env.TEST_DATABASE_URL ?? ''

if (command === 'consulta') {
  const [url = '', text = ''] = args
  const database = new SQL(url, { max: 1 })
  console.log(JSON.stringify(await database.unsafe(text)))
  await database.close()
} else {
  const admin = new SQL(address, { max: 1 })
  if (command === 'cria') {
    const name = `fluxstack_teste_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`
    await admin.unsafe(`CREATE DATABASE ${name}`)
    const url = new URL(address)
    url.pathname = `/${name}`
    console.log(url.href)
  } else {
    for (const name of args) await admin.unsafe(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`)
  }
  await admin.close()
}
