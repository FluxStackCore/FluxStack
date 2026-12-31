import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createLiveComponentCommand } from '@core/plugins/built-in/live-components/commands/create-live-component'
import type { CliContext } from '@core/plugins/types'

let project: string
beforeEach(() => {
  project = mkdtempSync(join(tmpdir(), 'fluxstack-live-'))
})
afterEach(() => {
  vi.restoreAllMocks()
  rmSync(project, { recursive: true, force: true })
})

describe('flux make:live', () => {
  it.each(['basic', 'counter', 'form', 'chat'])(
    '%s: a tela roda no navegador e o servidor aceita os campos dela',
    async (type) => {
      const logger = { info() {}, warn() {}, error() {}, debug() {} }
      await createLiveComponentCommand.handler(['Novo'], { type }, {
        workingDir: project,
        logger,
      } as unknown as CliContext)
      const server = readFileSync(join(project, 'app/server/live/Novo.ts'), 'utf8')
      const client = readFileSync(join(project, 'app/client/src/live/Novo.tsx'), 'utf8')

      expect(client.trimStart().startsWith("'use client'")).toBe(true)
      // `$field` só grava nos campos liberados, e basta a lista: `setValue` não entra em publicActions.
      const fields = [...client.matchAll(/\$field\('(\w+)'/g)].map((match) => match[1])
      const list = (name: string) => server.match(new RegExp(`static ${name} = \\[(.*?)\\]`))?.[1] ?? ''
      expect(list('publicActions')).not.toContain('setValue')
      for (const field of fields) expect(list('updatableFields')).toContain(`'${field}'`)
      expect(server).toContain('static updatableFields')
      // Um jeito só de mexer no estado, e as actions só depois de montar.
      expect(server).not.toMatch(/\bdeclare\b/)
      expect(client).not.toContain('initialState')
      expect(client).toContain('.$ready')
      expect(client).not.toContain('.$connected')
    },
  )
})
