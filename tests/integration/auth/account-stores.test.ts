// As contas respondem igual na memória, no SQLite e no Postgres: o caminho está em tests/fixtures/account-stores.ts.
import { execFileSync } from 'child_process'
import { afterAll, expect, it } from 'vitest'
import { dropDatabases, freshDatabase, itPostgres, postgresIsRequiredInCi } from '../../fixtures/postgres'

afterAll(dropDatabases)
postgresIsRequiredInCi()

function run(variant: string, env: Record<string, string> = {}) {
  const output = execFileSync('bun', ['tests/fixtures/account-stores.ts', variant], {
    env: { ...process.env, NODE_ENV: 'test', APP_URL: '', AUTH_BCRYPT_ROUNDS: '4', ...env },
    encoding: 'utf-8',
  })
  return JSON.parse(/^RESULTADO (.*)$/m.exec(output)?.[1] ?? 'null')
}

const EXPECTED = {
  admin: {
    resultado: 'promoted',
    sessaoDoEstranho: null,
    entram: [false, true],
    papel: ['admin'],
    deNovo: 'already',
  },
  custoDoHash: ['$2b$04$', '$2b$04$', '$2b$05$', true, 'antiga@x.com', true],
  cotas: { respostas: [true], recebidas: 0, confirmaA: true },
  limites: {
    // Sem o cookie de quem já entrou, nem a senha certa passa; com ele, ou depois do link do e-mail, sim.
    trancada: [false, false, true],
    peloLink: true,
    mesmoEndereco: [false, true, false],
    mesmaRede: 0,
  },
  emailErrado: { trocou: true, linksParaOErrado: 0, enderecoLivre: true },
  trocaDeEmail: {
    trocou: [{ ok: true, email: 'invasor1@x.com' }, { celular: null, quemConfirmou: 'invasor1@x.com' }, true],
    aviso: '/entrar/desfazer-email',
    enderecoReservado: false,
    desfez: [true, { ok: false, reason: 'invalid' }],
    invasor: [null, false, false],
    linkDoInvasor: { ok: false, reason: 'invalid' },
    senhaNova: [true, true],
    conta: [true, null],
  },
}

it('memória', () => expect(run('memoria')).toEqual(EXPECTED), 60_000)
it('SQLite', () => expect(run('sqlite', { SQLITE_FILE: ':memory:' })).toEqual(EXPECTED), 60_000)
itPostgres('Postgres', () => expect(run('postgres', { DATABASE_URL: freshDatabase() })).toEqual(EXPECTED), 60_000)
