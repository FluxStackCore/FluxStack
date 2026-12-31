import { expect, it } from 'vitest'
import { hintFor } from '@core/dev/hints'

it('migração com erro: a dica aponta o arquivo e avisa que salvar o .sql não religa o servidor', () => {
  const hint = hintFor('Migração app/0003_prazo.sql falhou e foi desfeita: no such table: tasks', {})
  expect(hint).toContain('app/server/db/migrations/0003_prazo.sql')
  expect(hint).toContain('reinicie')
})

it('Postgres: banco desligado e tabela que falta têm dica', () => {
  const down = hintFor(
    'Não foi possível conectar ao Postgres em localhost:5432/app: Failed to connect. Confira DATABASE_URL e se o banco está ligado.',
    {},
  )
  expect(down).toContain('bun run db:up')
  expect(hintFor('relation "tasks" does not exist', {})).toContain('a tabela tasks não foi criada')
  expect(hintFor('no such table: tasks', {})).toContain('a tabela tasks não foi criada')
})
