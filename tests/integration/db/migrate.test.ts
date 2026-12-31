// O aplicador de migrações num SQLite de verdade. Cada chamada é um processo do Bun: o Vitest não abre `bun:sqlite`.
import { spawn, spawnSync } from 'child_process'
import { once } from 'events'
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterAll, expect, it } from 'vitest'

const root = mkdtempSync(join(tmpdir(), 'fluxstack-migrate-'))
afterAll(() => rmSync(root, { recursive: true, force: true }))

interface Result {
  applied?: string[]
  foreignKeys?: number
  rows?: Record<string, unknown>[]
  error?: string
}

/** Um banco novo e a pasta de migrações dele. */
function project(name: string, files: Record<string, string>) {
  const dir = join(root, name)
  mkdirSync(dir, { recursive: true })
  const write = (more: Record<string, string>) => {
    for (const [file, sql] of Object.entries(more)) writeFileSync(join(dir, file), sql)
  }
  write(files)
  const env = { ...process.env, SQLITE_FILE: join(root, `${name}.sqlite`) }
  const args = (query = '', lockTimeout = '') => ['tests/fixtures/sqlite-migrate.ts', 'aplica', dir, lockTimeout, query]
  return {
    env,
    args,
    write,
    migrate(query = '', lockTimeout = ''): Result & { status: number | null } {
      const child = spawnSync('bun', args(query, lockTimeout), { env, encoding: 'utf-8' })
      return { ...(JSON.parse(child.stdout.trim().split('\n').at(-1) || '{}') as Result), status: child.status }
    },
  }
}

const PROJECTS = `
  CREATE TABLE projects (id INTEGER PRIMARY KEY, name TEXT NOT NULL);
  CREATE TABLE tasks (id INTEGER PRIMARY KEY, title TEXT, project_id INTEGER NOT NULL REFERENCES projects (id) ON DELETE CASCADE);
  INSERT INTO projects (id, name) VALUES (1, 'Site');
  INSERT INTO tasks (title, project_id) VALUES ('a', 1), ('b', 1), ('c', 1);
`

it('coluna nova chega a um banco com dados, e cada arquivo roda uma vez só', () => {
  const app = project('coluna', { '0001_projetos.sql': PROJECTS })
  expect(app.migrate().applied).toEqual(['app/0001_projetos.sql'])

  app.write({ '0002_prazo.sql': "ALTER TABLE tasks ADD COLUMN due TEXT NOT NULL DEFAULT 'sem prazo';" })
  const second = app.migrate('SELECT title, due FROM tasks ORDER BY id')
  expect(second.applied).toEqual(['app/0002_prazo.sql'])
  expect(second.rows).toEqual([
    { title: 'a', due: 'sem prazo' },
    { title: 'b', due: 'sem prazo' },
    { title: 'c', due: 'sem prazo' },
  ])

  const third = app.migrate('SELECT name FROM migrations ORDER BY name')
  expect(third.applied).toEqual([])
  expect(third.rows).toEqual([{ name: 'app/0001_projetos.sql' }, { name: 'app/0002_prazo.sql' }])
}, 60_000)

it('arquivo com erro: nada fica pela metade, o erro diz qual foi e, corrigido, segue de onde parou', () => {
  const app = project('erro', { '0001_projetos.sql': PROJECTS })
  app.migrate()
  app.write({
    '0002_quebrada.sql': 'ALTER TABLE tasks ADD COLUMN due TEXT; INSERT INTO nao_existe VALUES (1);',
    '0003_depois.sql': 'CREATE TABLE depois (id INTEGER);',
  })
  const broken = app.migrate()
  expect(broken.status).toBe(1)
  expect(broken.error).toContain('app/0002_quebrada.sql')
  expect(broken.error).toContain('nao_existe')

  app.write({ '0002_quebrada.sql': 'ALTER TABLE tasks ADD COLUMN done INTEGER NOT NULL DEFAULT 0;' })
  // `due` não ficou: a primeira metade do arquivo quebrado foi desfeita.
  const fixed = app.migrate("SELECT name FROM pragma_table_info('tasks') ORDER BY cid")
  expect(fixed.applied).toEqual(['app/0002_quebrada.sql', 'app/0003_depois.sql'])
  expect(fixed.rows?.map((row) => row.name)).toEqual(['id', 'title', 'project_id', 'done'])
}, 60_000)

// A receita de mudar uma tabela no SQLite (criar a nova, copiar, apagar a antiga, renomear). Com as chaves estrangeiras
// ligadas, o DROP apagava as linhas das tabelas que apontam para ela.
const RECREATE = `
  CREATE TABLE projects_new (id INTEGER PRIMARY KEY, name TEXT NOT NULL, slug TEXT NOT NULL DEFAULT '');
  INSERT INTO projects_new (id, name) SELECT id, name FROM projects;
  DROP TABLE projects;
  ALTER TABLE projects_new RENAME TO projects;
`

it('recriar uma tabela não apaga as linhas das que apontam para ela', () => {
  const app = project('recriar', { '0001_projetos.sql': PROJECTS })
  app.migrate()
  app.write({ '0002_slug.sql': RECREATE })
  const after = app.migrate('SELECT count(*) AS tasks FROM tasks')
  expect(after.applied).toEqual(['app/0002_slug.sql'])
  expect(after.rows).toEqual([{ tasks: 3 }])
  // Depois da migração, as chaves estrangeiras voltam a valer para o app.
  expect(after.foreignKeys).toBe(1)
}, 60_000)

it('migração que deixa linha apontando para o nada é desfeita', () => {
  const app = project('orfas', { '0001_projetos.sql': PROJECTS })
  app.migrate()
  app.write({ '0002_apaga.sql': 'DELETE FROM projects;' })
  const broken = app.migrate()
  expect(broken.status).toBe(1)
  expect(broken.error).toContain('app/0002_apaga.sql')
  expect(broken.error).toContain('tasks')
  expect(app.migrate('SELECT count(*) AS n FROM projects').error).toContain('app/0002_apaga.sql')

  app.write({ '0002_apaga.sql': 'DELETE FROM tasks; DELETE FROM projects;' })
  expect(app.migrate().applied).toEqual(['app/0002_apaga.sql'])
}, 60_000)

it('arquivo que fecha a transação por conta própria é recusado', () => {
  const app = project('commit', {
    '0001_solta.sql': 'CREATE TABLE a (id INTEGER); COMMIT; CREATE TABLE b (id INTEGER);',
  })
  const result = app.migrate()
  expect(result.status).toBe(1)
  expect(result.error).toContain('app/0001_solta.sql')
  expect(result.error).toContain('COMMIT')
}, 60_000)

it('seis servidores ligando juntos: cada arquivo é aplicado uma vez', async () => {
  const app = project('juntos', {
    '0001_projetos.sql': PROJECTS,
    '0002_mais.sql': "INSERT INTO projects (name) VALUES ('Loja');",
  })
  const children = Array.from({ length: 6 }, () => spawn('bun', app.args(), { env: app.env }))
  const outputs = await Promise.all(
    children.map(async (child) => {
      let stdout = ''
      child.stdout.on('data', (chunk) => {
        stdout += chunk
      })
      await once(child, 'close') // e não `exit`: a saída pode ainda estar chegando
      return JSON.parse(stdout.trim().split('\n').at(-1) || '{}') as Result
    }),
  )
  expect(outputs.map((output) => output.error)).toEqual(Array(6).fill(undefined))
  expect(outputs.flatMap((output) => output.applied).sort()).toEqual(['app/0001_projetos.sql', 'app/0002_mais.sql'])
  expect(app.migrate('SELECT count(*) AS n FROM projects').rows).toEqual([{ n: 2 }])
}, 60_000)

/** Outro processo com a escrita presa por `ms`, como uma instância no meio de uma migração demorada. */
async function hold(env: NodeJS.ProcessEnv, ms: number) {
  const other = spawn('bun', ['tests/fixtures/sqlite-migrate.ts', 'segura', String(ms)], { env })
  const closed = once(other, 'exit')
  await once(other.stdout, 'data')
  // Num objeto: devolvida direto, a promessa faria o `await hold()` esperar o processo terminar.
  return { closed }
}

// O `busy_timeout` do app é de 5 s: com a trava presa por mais que isso, o segundo servidor desistia com `database is locked`.
it('migração demorada em outra instância: a segunda espera e liga', async () => {
  const app = project('demorada', { '0001_projetos.sql': PROJECTS })
  const { closed } = await hold(app.env, 8000)
  const started = Date.now()
  const result = app.migrate('SELECT count(*) AS n FROM tasks')
  expect(result.error).toBeUndefined()
  expect(result.applied).toEqual(['app/0001_projetos.sql'])
  expect(result.rows).toEqual([{ n: 3 }])
  expect(Date.now() - started).toBeGreaterThan(5000)
  await closed
}, 60_000)

it('passado o prazo da trava, o erro diz que outra instância está migrando', async () => {
  const app = project('prazo', { '0001_projetos.sql': PROJECTS })
  const { closed } = await hold(app.env, 3000)
  const result = app.migrate('', '500')
  expect(result.status).toBe(1)
  expect(result.error).toContain('outra instância')
  await closed
}, 60_000)

// As tabelas como a 1.25 as criava (o `SCHEMA` de app/server/db/index.ts), mais uma do próprio projeto.
const SCHEMA_1_25 = `
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE,
    password TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'user',
    remember_token TEXT,
    created_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS sessions (key TEXT PRIMARY KEY, value TEXT NOT NULL, expires_at INTEGER);
  CREATE INDEX IF NOT EXISTS sessions_expires_at ON sessions (expires_at);
  CREATE TABLE IF NOT EXISTS jobs (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    payload TEXT NOT NULL,
    run_at INTEGER,
    running INTEGER NOT NULL DEFAULT 0,
    attempts INTEGER NOT NULL DEFAULT 0,
    cron TEXT,
    error TEXT,
    failed_at INTEGER
  );
  CREATE INDEX IF NOT EXISTS jobs_run_at ON jobs (run_at);
  CREATE TABLE IF NOT EXISTS notes (id INTEGER PRIMARY KEY, body TEXT NOT NULL);
`

const APP_MIGRATIONS = readdirSync('app/server/db/migrations').filter((name) => name.endsWith('.sql'))

it('banco criado pela 1.25, com dados: as migrações do app entram sem tocar em nada', () => {
  const env = { ...process.env, NODE_ENV: 'development', SQLITE_FILE: join(root, 'da-1.25.sqlite') }
  const bun = (script: string) => {
    const child = spawnSync('bun', ['-e', script], { env, encoding: 'utf-8' })
    expect(child.status, child.stderr).toBe(0)
    return child.stdout.trim().split('\n').at(-1) ?? ''
  }
  const dump = `JSON.stringify(['users', 'sessions', 'jobs', 'notes'].map((table) => db.query('SELECT * FROM ' + table).all()))`
  const before = bun(`import { Database } from 'bun:sqlite'
    const db = new Database(process.env.SQLITE_FILE, { create: true, strict: true })
    db.exec(${JSON.stringify(SCHEMA_1_25)})
    db.exec("PRAGMA journal_mode = WAL")
    db.exec("INSERT INTO users (name, email, password, created_at) VALUES ('Ana', 'ana@x.com', 'hash', '2026-12-01')")
    db.exec("INSERT INTO sessions (key, value, expires_at) VALUES ('s1', '{}', 99999999999999)")
    db.exec("INSERT INTO jobs (name, payload, run_at, cron) VALUES ('email', '{}', 1, '0 3 * * *')")
    db.exec("INSERT INTO notes (body) VALUES ('minha')")
    console.log(${dump})
    db.close()`)
  expect(JSON.parse(before).map((rows: unknown[]) => rows.length)).toEqual([1, 1, 1, 1])

  const open = `const { db: open } = await import(${JSON.stringify(join(process.cwd(), 'app/server/db/index.ts'))})
    const db = open()
    console.log(JSON.stringify(db.query('SELECT name FROM migrations').all()))
    console.log(${dump})
    db.close()`
  const child = spawnSync('bun', ['-e', open], { env, encoding: 'utf-8' })
  expect(child.status, child.stderr).toBe(0)
  const lines = child.stdout.trim().split('\n')
  expect(JSON.parse(lines.at(-2) ?? '')).toEqual(APP_MIGRATIONS.map((name) => ({ name: `app/${name}` })))
  // As linhas são as mesmas; `users` só ganhou a coluna do e-mail confirmado, vazia.
  const [[ana], ...others] = JSON.parse(before)
  expect(JSON.parse(lines.at(-1) ?? '')).toEqual([[{ ...ana, email_verified_at: null }], ...others])
}, 60_000)

// No Windows, o `mkdirSync` do Bun recusa '.' e '..' mesmo com `recursive`.
it('SQLITE_FILE sem pasta (copia.sqlite) abre na pasta do projeto', () => {
  const file = `fluxstack-solto-${process.pid}.sqlite`
  const script = `const { db } = await import(${JSON.stringify(join(process.cwd(), 'app/server/db/index.ts'))})
    console.log(db().query('SELECT count(*) AS n FROM migrations').get().n)
    db().close()`
  try {
    const child = spawnSync('bun', ['-e', script], {
      env: { ...process.env, NODE_ENV: 'development', SQLITE_FILE: file },
      encoding: 'utf-8',
    })
    expect(child.status, child.stderr).toBe(0)
    expect(child.stdout.trim().split('\n').at(-1)).toBe(String(APP_MIGRATIONS.length))
  } finally {
    for (const suffix of ['', '-wal', '-shm']) rmSync(file + suffix, { force: true })
  }
}, 60_000)

// Os dois arquivos abaixo saíram do `drizzle-kit generate` (0.31), sem mudança: crases, `--> statement-breakpoint`,
// numeração a partir de 0000 e, no segundo, a receita de recriar a tabela com os PRAGMA dele.
const DRIZZLE_0000 = [
  'CREATE TABLE `comments` (',
  '\t`id` integer PRIMARY KEY NOT NULL,',
  '\t`body` text NOT NULL,',
  '\t`task_id` integer NOT NULL,',
  '\tFOREIGN KEY (`task_id`) REFERENCES `tasks`(`id`) ON UPDATE no action ON DELETE cascade',
  ');',
  '--> statement-breakpoint',
  'CREATE TABLE `tasks` (',
  '\t`id` integer PRIMARY KEY NOT NULL,',
  '\t`title` text NOT NULL,',
  '\t`done` integer DEFAULT false NOT NULL,',
  '\t`user_id` integer NOT NULL',
  ');',
].join('\n')
const DRIZZLE_0001 = [
  'PRAGMA foreign_keys=OFF;--> statement-breakpoint',
  'CREATE TABLE `__new_tasks` (',
  '\t`id` integer PRIMARY KEY NOT NULL,',
  '\t`title` text,',
  '\t`due` text,',
  '\t`done` integer DEFAULT false NOT NULL,',
  '\t`user_id` integer NOT NULL',
  ');',
  '--> statement-breakpoint',
  'INSERT INTO `__new_tasks`("id", "title", "due", "done", "user_id") SELECT "id", "title", "due", "done", "user_id" FROM `tasks`;--> statement-breakpoint',
  'DROP TABLE `tasks`;--> statement-breakpoint',
  'ALTER TABLE `__new_tasks` RENAME TO `tasks`;--> statement-breakpoint',
  'PRAGMA foreign_keys=ON;',
].join('\n')

it('migrações geradas pelo drizzle-kit são aplicadas sem adaptação, uma vez, e sem perder as linhas dependentes', () => {
  const app = project('drizzle', {
    '0000_far_reaper.sql': DRIZZLE_0000,
    '0000_z_dados.sql':
      "INSERT INTO tasks (title, user_id) VALUES ('a', 1); INSERT INTO comments (body, task_id) VALUES ('x', 1), ('y', 1);",
    '0001_contas.sql': 'CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY);',
  })
  expect(app.migrate().applied).toEqual(['app/0000_far_reaper.sql', 'app/0000_z_dados.sql', 'app/0001_contas.sql'])

  app.write({ '0001_dry_yellow_claw.sql': DRIZZLE_0001 })
  const after = app.migrate('SELECT (SELECT count(*) FROM tasks) AS tasks, (SELECT count(*) FROM comments) AS comments')
  expect(after.applied).toEqual(['app/0001_dry_yellow_claw.sql'])
  expect(after.rows).toEqual([{ tasks: 1, comments: 2 }])
  expect(after.foreignKeys).toBe(1)
  expect(app.migrate().applied).toEqual([])
}, 60_000)
