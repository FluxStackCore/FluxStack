import { execFileSync } from 'child_process'
import { expect, it } from 'vitest'

it('a fila na memória e no SQLite se comportam igual, e a tarefa entra na transação de quem a cria', () => {
  const env = { ...process.env, NODE_ENV: 'test', SQLITE_FILE: ':memory:' }
  const output = execFileSync('bun', ['tests/fixtures/job-stores.ts'], { env, encoding: 'utf-8' })
  const { memory, sqlite, desfeita } = JSON.parse(output.trim().split('\n').at(-1) ?? '')
  expect(memory).toEqual({
    desconhecida: [null, null, 1],
    proxima: [50, null],
    maisAntigaPrimeiro: ['{"n":2}', 1, null],
    single: null,
    contagem: { waiting: 1, running: 2, failed: 0 },
    renovada: [null, null, 200],
    quedaVolta: [true, 2],
    entregaVencida: { waiting: 1, running: 1, failed: 0 },
    devolvida: [null, 3],
    falhou: [[{ name: 'a', attempts: 4, error: 'quebrou', failedAt: 410 }], null, null],
    denovo: [true, false, []],
    denovoZera: ['{"n":1}', 1],
    mesmaRepeticao: 1000,
    repeticao: [2030, 'null', '5 * * * *'],
    repeticaoContinua: [3000, 1],
    repeticaoSaiu: null,
    limite: [1000, 'erro 1004'],
  })
  expect(sqlite).toEqual(memory)
  expect(desfeita).toBe(true)
}, 60_000)
