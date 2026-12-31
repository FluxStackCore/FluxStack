// O que se digita no terminal: opção com `=`, erro de digitação, ajuda, código de saída e nomes.
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CliCommandRegistry } from '@core/cli/command-registry'
import { generatorRegistry } from '@core/cli/generators'
import type { GeneratorContext } from '@core/cli/generators/types'
import { buildLogger } from '@core/utils/build-logger'

describe('opções', () => {
  const cli = new CliCommandRegistry()
  const handler = vi.fn()
  cli.register({
    name: 'demo',
    description: 'demo',
    arguments: [{ name: 'nome', description: 'nome', required: true }],
    options: [
      { name: 'port', short: 'p', description: 'porta', type: 'number' },
      { name: 'dry-run', description: 'ensaio', type: 'boolean', default: false },
      { name: 'tag', description: 'tags', type: 'array' },
      { name: 'template', short: 't', description: 'modelo' },
      { name: 'type', description: 'tipo', choices: ['basic', 'form'] },
    ],
    handler,
  })
  let errors: string
  beforeEach(() => {
    errors = ''
    handler.mockClear()
    vi.spyOn(buildLogger, 'info').mockImplementation(() => {})
    vi.spyOn(buildLogger, 'error').mockImplementation((...parts: unknown[]) => void (errors += parts.join(' ')))
  })
  afterEach(() => vi.restoreAllMocks())

  it('valor fora da lista é erro, com as opções que existem', async () => {
    expect(await cli.execute('demo', ['x', '--type=formulario'])).toBe(1)
    expect(errors).toContain('basic, form')
    expect(handler).not.toHaveBeenCalled()
    expect(await cli.execute('demo', ['x', '--type=form'])).toBe(0)
  })

  it.each([
    [['--port', '4000'], { port: 4000 }],
    [['--port=4000'], { port: 4000 }],
    [['-p=4000'], { port: 4000 }],
    [['-p', '-1'], { port: -1 }],
    [['--dry-run'], { 'dry-run': true }],
    [['--dry-run=true'], { 'dry-run': true }],
    [['--dry-run=false'], { 'dry-run': false }],
    [['--tag=a', '--tag', 'b'], { tag: ['a', 'b'] }],
    [['--template=a=b'], { template: 'a=b' }],
  ])('%j', async (args, expected) => {
    expect(await cli.execute('demo', ['x', ...args])).toBe(0)
    expect(handler.mock.calls[0]?.slice(0, 2)).toMatchObject([['x'], expected])
  })

  it.each([
    ['--dryrun', 'Você quis dizer --dry-run?'],
    ['--prot=4000', 'Você quis dizer --port?'],
    ['--qualquer', 'Opção desconhecida: --qualquer'],
    ['-x', 'Opção desconhecida: -x'],
    ['--port=abc', '--port precisa de um número'],
    ['--dry-run=talvez', '--dry-run'],
    ['--template', '--template precisa de um valor'],
  ])('%s é recusado e nada roda', async (arg, message) => {
    expect(await cli.execute('demo', ['x', arg])).toBe(1)
    expect(errors).toContain(message)
    expect(handler).not.toHaveBeenCalled()
  })

  it('--help mostra a ajuda do comando em vez de rodá-lo', async () => {
    expect(await cli.execute('demo', ['--help'])).toBe(0)
    expect(handler).not.toHaveBeenCalled()
  })
})

describe('nomes', () => {
  let project: string
  beforeEach(() => void (project = mkdtempSync(join(tmpdir(), 'flux-nomes-'))))
  afterEach(() => rmSync(project, { recursive: true, force: true }))

  it.each(['controller', 'route', 'component', 'service', 'plugin'])('%s não grava fora do projeto', async (type) => {
    // Bem fundo na pasta temporária: se um nome escapar, o arquivo ainda cai dentro dela.
    const context = { workingDir: join(project, '1/2/3/4/5/6/7'), config: {}, logger: console, utils: {} }
    for (const name of ['../../../../../fora', 'a/b', 'a\\b', '1a', 'a b', '']) {
      const run = generatorRegistry.get(type)!.generate(context as unknown as GeneratorContext, { name })
      await expect(run, name).rejects.toThrow(/nome/i)
    }
    expect(readdirSync(project)).toEqual([])
  })
})

describe('código de saída', () => {
  const flux = (...args: string[]) => spawnSync('bun', ['core/cli/index.ts', ...args], { timeout: 60_000 }).status
  it.each([
    [['generate', 'inexistente', 'x']],
    [['generate', 'route', '../x']],
    [['generate', 'route', 'x', '--dryrun']],
    [['make:plugin', 'nome/ruim']],
    [['make:live', 'minusculo']],
    [['create', 'x', '--mode=outro']],
    [['help', 'inexistente']],
  ])(
    '%j sai com 1',
    (args) => {
      expect(flux(...args)).toBe(1)
    },
    60_000,
  )
})
