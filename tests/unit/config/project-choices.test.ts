// O que o gerador escolhe por projeto fica no package.json dele: a configuração do framework mora em core/, que o
// projeto não edita, e o `.env` não chega a quem clona, ao CI nem à imagem (#116, #141).
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { projectChoice } from '@core/config/project'

let project: string
beforeEach(() => {
  project = mkdtempSync(join(tmpdir(), 'fluxstack-escolhas-'))
})
afterEach(() => rmSync(project, { recursive: true, force: true }))

const write = (text: string) => writeFileSync(join(project, 'package.json'), text)

it('lê a escolha de "fluxstack" no package.json do projeto', () => {
  write(JSON.stringify({ name: 'loja', fluxstack: { typedLinks: true } }))
  expect(projectChoice('typedLinks', project)).toBe(true)
  expect(projectChoice('outra', project)).toBeUndefined()
})

it.each([
  ['sem package.json (imagem só com o build)', undefined],
  ['sem a chave', JSON.stringify({ name: 'loja' })],
  ['com a chave em outro formato', JSON.stringify({ fluxstack: 'sim' })],
  ['com o arquivo quebrado', '{ "name": '],
])('%s, não há escolha e nada quebra', (_caso, text) => {
  if (text !== undefined) write(text)
  expect(projectChoice('typedLinks', project)).toBeUndefined()
})

it('é o padrão de TYPED_LINKS: desligado neste repositório, que não fez a escolha', async () => {
  const { buildConfig } = await import('@config/system/build.config')
  expect(projectChoice('typedLinks')).toBeUndefined()
  expect(buildConfig.build.typedLinks).toBe(false)
})
