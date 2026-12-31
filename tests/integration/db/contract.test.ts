// O contrato de app/server/db: contas, sessões e tarefas respondem igual no SQLite e no Postgres. As verificações ficam
// num arquivo só (tests/fixtures/db-contract.ts), rodado uma vez por variante, cada uma num banco novo.
import { execFileSync } from 'child_process'
import { afterAll, expect, it } from 'vitest'
import { dropDatabases, freshDatabase, itPostgres, postgresIsRequiredInCi } from '../../fixtures/postgres'

afterAll(dropDatabases)
postgresIsRequiredInCi()

function contract(variant: 'sqlite' | 'postgres', env: Record<string, string>) {
  const output = execFileSync('bun', ['tests/fixtures/db-contract.ts', variant], {
    env: { ...process.env, NODE_ENV: 'test', ...env },
    encoding: 'utf-8',
  })
  return JSON.parse(output.trim().split('\n').at(-1) ?? '')
}

const EXPECTED = {
  contas: {
    oitoCadastrosJuntos: { criadas: 1, recusadas: ['AuthValidationError'], campo: ['email'], linhas: 1 },
    conta: {
      id: ['number', true, true],
      campoDoId: 'id',
      json: { name: 'Ana', email: 'ana@x.com', role: 'user', emailVerified: false },
      criadaEm: true,
      papel: ['user'],
      senhaGuardadaComHash: true,
      acento: 'Bia Ação ✓',
    },
    porId: ['Ana', 'Ana', null, null, null, null],
    porEmail: [null, null, null],
    senha: [true, false, false, false],
    lembrar: ['lembra-1', 'Ana', null, null],
    esquecer: null,
    papelNovo: [['admin'], ['user']],
    senhaTrocada: [false, true],
    confirmar: [false, false, true, true, true, true, false],
    nadaAMudar: true,
    duasTrocasDeSenha: [true, false],
    senhaQueFicou: [true, false, false],
    emailDeOutraConta: ['AuthValidationError', 'Ana'],
    trocaTudo: [true, null, ['editor'], false, 'bia@x.com'],
    makeAdmin: ['Ana', 'function', 2],
  },
  sessoes: {
    guarda: [{ nome: 'Ação ✓ "aspas"', lista: [1, null, true, { a: 'b' }] }, true, null, false],
    substitui: ['sem prazo', 1],
    apaga: [true, false, null],
    vence: [null, false, 'x', 0],
    limpeza: [4, 2],
    contagem: [50, 50, 50],
    contas: [30, 35, 7],
    contagemVencidaRecomeca: 1,
    lembra: [{ valor: 1 }, { valor: 1 }, 1],
    usoUnico: [1, false],
    esvazia: [0, null],
  },
  fila: {
    dezPegandoJuntos: { entregas: 40, tarefas: 40 },
    umaPorVez: 1,
    horaQuebrada: ['number', true, '"hora quebrada"'],
    semNomes: [null, null, null],
  },
}

function expectContract(report: { tarefas: [unknown, unknown] }) {
  const { tarefas, ...rest } = report
  expect(rest).toEqual(EXPECTED)
  expect(tarefas[0]).toEqual(tarefas[1])
}

it('SQLite cumpre o contrato de contas, sessões e tarefas', () => {
  expectContract(contract('sqlite', { SQLITE_FILE: ':memory:' }))
}, 120_000)

itPostgres(
  'Postgres cumpre o mesmo contrato',
  () => {
    expectContract(contract('postgres', { DATABASE_URL: freshDatabase() }))
  },
  120_000,
)
