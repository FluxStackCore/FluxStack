import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { removedVariableNotices } from '@core/config/removed-variables'

let project: string
beforeEach(() => {
  project = mkdtempSync(join(tmpdir(), 'fluxstack-variaveis-'))
  mkdirSync(join(project, 'config'))
  mkdirSync(join(project, 'app', 'server'), { recursive: true })
})
afterEach(() => rmSync(project, { recursive: true, force: true }))

it('avisa das variáveis que ninguém mais lê, numa mensagem só', () => {
  const notices = removedVariableNotices({ MAIL_HOST: 'smtp.site.com', REDIS_URL: 'redis://x', PORT: '3000' }, project)
  expect(notices).toHaveLength(1)
  expect(notices[0]).toContain('MAIL_HOST, REDIS_URL')
  expect(notices[0]).toContain("config.string('MAIL_HOST')")
  expect(notices[0]).not.toContain('PORT')
})

it('vazia, ou usada pelo código do projeto, não gera aviso', () => {
  writeFileSync(join(project, 'config', 'mail.config.ts'), "host: config.string('MAIL_HOST', '')")
  expect(removedVariableNotices({ MAIL_HOST: 'smtp.site.com', REDIS_URL: ' ' }, project)).toEqual([])
})

it('sem o código do projeto (imagem Docker), não avisa', () => {
  rmSync(join(project, 'app', 'server'), { recursive: true })
  expect(removedVariableNotices({ MAIL_HOST: 'smtp.site.com' }, project)).toEqual([])
})

it('nunca avisa de uma variável que o framework lê ou que vai voltar', () => {
  const list = readFileSync('core/config/removed-variables.ts', 'utf-8').match(/^ {4}'\w+',$/gm) ?? []
  const names = list.map((line) => line.trim().slice(1, -2))
  expect(names.length).toBeGreaterThan(20)
  const env = Object.fromEntries(names.map((name) => [name, 'x']))
  // As pastas deste repositório: se algum arquivo ainda cita a variável, ela não aparece na mensagem.
  const [notice = ''] = removedVariableNotices(env)
  for (const name of names) expect(notice).toContain(name)
  expect(removedVariableNotices({ DATABASE_URL: 'postgres://x' }, project)).toEqual([])
})
