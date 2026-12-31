import { expect, it } from 'vitest'
import { hintFor } from '@core/dev/hints'

it('migração com erro: a dica aponta o arquivo e avisa que salvar o .sql não religa o servidor', () => {
  const hint = hintFor('Migração app/0003_prazo.sql falhou e foi desfeita: no such table: tasks', {})
  expect(hint).toContain('app/server/db/migrations/0003_prazo.sql')
  expect(hint).toContain('reinicie')
})
