// As mesmas verificações nas duas variantes de app/server/db: `bun tests/fixtures/db-contract.ts sqlite|postgres`.
// Rodado por tests/integration/db/contract.test.ts, que exige a mesma resposta das duas. Mudou contas, sessões ou
// tarefas numa variante? A verificação entra aqui, e a outra variante tem de passar por ela.
import { MemoryJobStore, type JobStore } from '@core/server/jobs'
import { initAuth } from '@server/auth'
import type { Authenticatable, UserProvider } from '@server/auth/contracts'
import type { CacheDriver } from '@server/cache/contracts'
import { story } from './job-story'

interface Variant {
  provider: UserProvider
  sessions: CacheDriver
  jobs: JobStore
  setRole(userId: string | number, role: string): Promise<void>
  changePassword(userId: string | number, password: string): Promise<void>
  /** O que o `make:admin` usa, sem o servidor ligado. */
  userProvider(): UserProvider
  /** Quantas linhas a tabela tem, contando as vencidas. */
  rows(table: 'users' | 'sessions' | 'jobs'): Promise<number>
}

async function sqlite(): Promise<Variant> {
  const { db } = await import('@server/db')
  const { SqliteUserProvider, changePassword, setRole, userProvider } = await import('@server/db/accounts')
  const { SqliteSessionStore } = await import('@server/db/sessions')
  const { SqliteJobStore } = await import('@server/db/jobs')
  return {
    provider: new SqliteUserProvider(),
    sessions: new SqliteSessionStore(),
    jobs: new SqliteJobStore(),
    setRole,
    changePassword,
    userProvider,
    rows: async (table) => db().query<{ n: number }, []>(`SELECT COUNT(*) AS n FROM ${table}`).get()?.n ?? 0,
  }
}

async function postgres(): Promise<Variant> {
  const { migrate, sql } = await import('@server/db/postgres')
  const { PostgresUserProvider, changePassword, setRole, userProvider } = await import('@server/db/postgres/accounts')
  const { PostgresSessionStore } = await import('@server/db/postgres/sessions')
  const { PostgresJobStore } = await import('@server/db/postgres/jobs')
  await migrate()
  return {
    provider: new PostgresUserProvider(),
    sessions: new PostgresSessionStore(),
    jobs: new PostgresJobStore(),
    setRole,
    changePassword,
    userProvider,
    rows: async (table) => {
      const [row]: { n: number }[] = await sql.unsafe(`SELECT COUNT(*)::int AS n FROM ${table}`)
      return row?.n ?? 0
    },
  }
}

async function accounts({ provider, setRole, changePassword, userProvider, rows }: Variant) {
  const log: Record<string, unknown> = {}
  const ana = { name: 'Ana', email: 'ana@x.com', password: 'segredo1' }
  const name = (user: Authenticatable | null) => (user ? (user.toJSON().name ?? '?') : null)

  const together = await Promise.allSettled(Array.from({ length: 8 }, () => provider.createUser(ana)))
  const refused = together.flatMap((result) => (result.status === 'rejected' ? [result.reason as unknown] : []))
  log.oitoCadastrosJuntos = {
    criadas: together.length - refused.length,
    recusadas: [...new Set(refused.map((error) => (error instanceof Error ? error.name : String(error))))],
    campo: [...new Set(refused.map((error) => (error instanceof Error && 'field' in error ? error.field : null)))],
    linhas: await rows('users'),
  }

  const bia = await provider.createUser({ name: 'Bia Ação ✓', email: 'bia@x.com', password: 'segredo-da-bia' })
  const found = await provider.retrieveByCredentials({ email: ana.email })
  if (!found) throw new Error('a conta criada não foi encontrada pelo e-mail')
  const id = found.getAuthId()
  // O número em si não entra: no Postgres, um cadastro recusado também gasta um.
  const { id: sameId, createdAt, ...json } = found.toJSON()
  log.conta = {
    id: [typeof id, sameId === id, Number(bia.getAuthId()) > Number(id)],
    campoDoId: found.getAuthIdField(),
    json,
    criadaEm: typeof createdAt === 'string' && !Number.isNaN(Date.parse(createdAt)),
    papel: found.getRoles?.(),
    senhaGuardadaComHash: found.getAuthPassword() !== ana.password && found.getAuthPassword().length > 20,
    acento: name(await provider.retrieveById(bia.getAuthId())),
  }
  log.porId = [
    name(await provider.retrieveById(id)),
    name(await provider.retrieveById(String(id))),
    name(await provider.retrieveById('abc')),
    name(await provider.retrieveById(''.padEnd(30, '9'))),
    name(await provider.retrieveById(987_654)),
    name(await provider.retrieveById("1' OR '1'='1")),
  ]
  log.porEmail = [
    name(await provider.retrieveByCredentials({ email: 'ninguem@x.com' })),
    name(await provider.retrieveByCredentials({ email: 'ANA@X.COM' })),
    name(await provider.retrieveByCredentials({ email: "' OR 1=1 --" })),
  ]
  log.senha = [
    await provider.validateCredentials(found, { password: ana.password }),
    await provider.validateCredentials(found, { password: 'errada' }),
    await provider.validateCredentials(found, { password: 123 }),
    await provider.validateCredentials(found, {}),
  ]

  await provider.updateRememberToken(found, 'lembra-1')
  log.lembrar = [
    found.getRememberToken(),
    name(await provider.retrieveByToken(id, 'lembra-1')),
    name(await provider.retrieveByToken(id, 'outro')),
    name(await provider.retrieveByToken(bia.getAuthId(), 'lembra-1')),
  ]
  await provider.updateRememberToken(found, null)
  log.esquecer = name(await provider.retrieveByToken(id, 'lembra-1'))

  await setRole(id, 'admin')
  log.papelNovo = [
    (await provider.retrieveById(id))?.getRoles?.(),
    (await provider.retrieveById(bia.getAuthId()))?.getRoles?.(),
  ]
  await changePassword(id, 'segredo2')
  const changed = await provider.retrieveById(id)
  log.senhaTrocada = changed && [
    await provider.validateCredentials(changed, { password: ana.password }),
    await provider.validateCredentials(changed, { password: 'segredo2' }),
  ]

  // updateAccount: grava só se a senha e o e-mail ainda são os de quem foi lido.
  const update = async (
    user: Authenticatable | null,
    changes: Parameters<NonNullable<UserProvider['updateAccount']>>[1],
  ) =>
    user && provider.updateAccount
      ? provider.updateAccount(user, changes).catch((error: unknown) => (error instanceof Error ? error.name : 'erro'))
      : 'sem updateAccount'
  const stale = await provider.retrieveById(id)
  log.confirmar = [
    stale?.isEmailVerified?.(),
    stale?.toJSON().emailVerified,
    await update(stale, { emailVerified: true }),
    (await provider.retrieveById(id))?.isEmailVerified?.(),
    (await provider.retrieveById(id))?.toJSON().emailVerified,
    await update(await provider.retrieveById(id), { emailVerified: false }),
    (await provider.retrieveById(id))?.isEmailVerified?.(),
  ]
  log.nadaAMudar = await update(stale, {})
  // Dois pedidos com a mesma leitura da conta: só o primeiro troca a senha (o link de "esqueci a senha" vale uma vez).
  const [one, two] = [await provider.retrieveById(id), await provider.retrieveById(id)]
  log.duasTrocasDeSenha = [await update(one, { password: 'segredo3' }), await update(two, { password: 'segredo4' })]
  const now = await provider.retrieveById(id)
  log.senhaQueFicou = now && [
    await provider.validateCredentials(now, { password: 'segredo3' }),
    await provider.validateCredentials(now, { password: 'segredo4' }),
    now.getAuthPassword().includes('segredo3'),
  ]
  log.emailDeOutraConta = [
    await update(now, { email: 'bia@x.com' }),
    name(await provider.retrieveByCredentials({ email: ana.email })),
  ]
  log.trocaTudo = [
    await update(now, { email: 'ana@nova.com', role: 'editor', emailVerified: true }),
    name(await provider.retrieveByCredentials({ email: ana.email })),
    (await provider.retrieveByCredentials({ email: 'ana@nova.com' }))?.getRoles?.(),
    // Quem leu a conta antes da troca do e-mail não grava mais nela.
    await update(now, { role: 'admin' }),
    (await provider.retrieveById(bia.getAuthId()))?.toJSON().email,
  ]
  const fromCommand = userProvider()
  log.makeAdmin = [
    name(await fromCommand.retrieveByCredentials({ email: 'ana@nova.com' })),
    typeof fromCommand.updateAccount,
    await rows('users'),
  ]
  return log
}

async function sessions({ sessions: store, rows }: Variant) {
  const log: Record<string, unknown> = {}
  const text = { nome: 'Ação ✓ "aspas"', lista: [1, null, true, { a: 'b' }] }

  await store.set('a', text)
  log.guarda = [await store.get('a'), await store.has('a'), await store.get('nada'), await store.has('nada')]
  await store.set('a', 'outra', 60)
  await store.set('a', 'sem prazo')
  log.substitui = [await store.get('a'), await rows('sessions')]
  log.apaga = [await store.delete('a'), await store.delete('a'), await store.get('a')]

  await store.set('curta', 1, 0.05)
  await store.set('quebrada', 2, 0.0505)
  await store.set('longa', 'x', 60)
  await store.set('eterna', 0)
  await Bun.sleep(120)
  log.vence = [
    await store.get('curta'),
    await store.has('quebrada'),
    await store.get('longa'),
    await store.get('eterna'),
  ]
  const before = await rows('sessions')
  await store.gc()
  log.limpeza = [before, await rows('sessions')]

  const counted = await Promise.all(Array.from({ length: 50 }, () => store.increment('n')))
  log.contagem = [Math.max(...counted), new Set(counted).size, await store.get('n')]
  log.contas = [await store.decrement('n', 20), await store.increment('n', 5), await store.increment('nova', 7)]
  await store.set('tentativas', 9, 0.02)
  await Bun.sleep(60)
  log.contagemVencidaRecomeca = await store.increment('tentativas')

  let calls = 0
  const compute = async () => ({ valor: ++calls })
  log.lembra = [await store.remember('conta', 60, compute), await store.remember('conta', 60, compute), calls]

  // O link de uso único: de vinte pedidos juntos com a mesma chave, só um a apaga.
  await store.set('link', 'uma vez', 60)
  const used = await Promise.all(Array.from({ length: 20 }, () => store.delete('link')))
  log.usoUnico = [used.filter(Boolean).length, await store.delete('link')]

  await store.flush()
  log.esvazia = [await rows('sessions'), await store.get('longa')]
  return log
}

async function queue({ jobs: store }: Variant) {
  const log: Record<string, unknown> = {}
  const names = ['juntas', 'uma']
  // Tudo o que a história comum deixou para trás fica fora: nomes que só estas verificações usam.
  for (let i = 0; i < 40; i++) await store.add('juntas', String(i), i)
  const taken: number[] = []
  await Promise.all(
    Array.from({ length: 10 }, async () => {
      for (;;) {
        const job = await store.claim({ names, singles: [], now: 1000, until: Date.now() + 60_000 })
        if (!job) return
        taken.push(job.id)
      }
    }),
  )
  log.dezPegandoJuntos = { entregas: taken.length, tarefas: new Set(taken).size }

  for (let i = 0; i < 5; i++) await store.add('uma', String(i), 0)
  const now = Date.now()
  const singles = await Promise.all(
    Array.from({ length: 5 }, () => store.claim({ names: ['uma'], singles: ['uma'], now, until: now + 60_000 })),
  )
  log.umaPorVez = singles.filter(Boolean).length

  const id = await store.add('juntas', '"hora quebrada"', 2000.5)
  const fraction = await store.claim({ names: ['juntas'], singles: [], now: 2001, until: 2500.75 })
  log.horaQuebrada = [typeof id, fraction?.id === id, fraction?.payload]
  log.semNomes = [
    await store.claim({ names: [], singles: [], now: 9e15, until: 9e15 }),
    await store.nextAt([]),
    await store.renew([], 0),
  ]
  return log
}

const variant = await (process.argv[2] === 'postgres' ? postgres() : sqlite())
initAuth({ provider: variant.provider, sessionStore: variant.sessions })
const report = {
  contas: await accounts(variant),
  sessoes: await sessions(variant),
  // A fila tem de contar a mesma história que a da memória, que é a referência do contrato.
  tarefas: [await story(variant.jobs), await story(new MemoryJobStore())],
  fila: await queue(variant),
}
console.log(JSON.stringify(report))
process.exit(0)
