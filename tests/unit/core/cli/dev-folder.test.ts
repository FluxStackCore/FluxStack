// Projeto aberto por uma junção do Windows: o `bun --watch` compara o caminho da pasta com o de cada arquivo, que vem
// resolvido, e não vigiava nenhum. O dev ligava e nunca religava.
import { EventEmitter } from 'node:events'
import { mkdtempSync, realpathSync, rmdirSync, rmSync, symlinkSync, unlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PassThrough } from 'node:stream'
import { afterEach, expect, it, vi } from 'vitest'

const { spawn } = vi.hoisted(() => ({ spawn: vi.fn() }))
vi.mock('child_process', async (original) => ({ ...(await original<object>()), spawn }))
vi.mock('@core/build/route-types', () => ({ watchRouteTypes: () => () => {} }))
vi.mock('@core/dev/watch-types', () => ({ watchTypes: () => () => {} }))
vi.mock('@core/cli/security-notice', () => ({
  securityCheckEnabled: () => false,
  startSecurityCheck: () => ({ ready: Promise.resolve(null) }),
}))

const folder = realpathSync(mkdtempSync(join(tmpdir(), 'fluxstack-dev-juncao-')))
const real = mkdtempSync(join(folder, 'projeto-'))
const link = join(folder, 'atalho')
symlinkSync(real, link, 'junction')
afterEach(() => {
  vi.restoreAllMocks()
  if (process.platform === 'win32') rmdirSync(link)
  else unlinkSync(link)
  rmSync(folder, { recursive: true })
})

it('o servidor do dev roda na pasta verdadeira do projeto', async () => {
  const child = Object.assign(new EventEmitter(), { stderr: new PassThrough(), kill: vi.fn() })
  spawn.mockReturnValue(child)
  vi.spyOn(process, 'cwd').mockReturnValue(link)
  const { devCommand } = await import('@core/cli/commands/dev')
  const running = devCommand.handler([], { port: 3000, 'frontend-port': 5173, 'backend-only': true }, {} as never)
  await vi.waitFor(() => expect(spawn).toHaveBeenCalled())
  child.emit('exit', 0)
  await running
  expect(spawn.mock.calls[0]?.[2]).toMatchObject({ cwd: real })
})
