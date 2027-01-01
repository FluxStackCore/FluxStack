// Mensagens da linha de comando que deixavam a pessoa sem saber o que fazer.
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

const root = process.cwd()
let folder: string
beforeAll(() => {
  folder = mkdtempSync(join(tmpdir(), 'fluxstack-mensagens-'))
})
afterAll(() => rmSync(folder, { recursive: true, force: true, maxRetries: 5 }))

function bun(cwd: string, file: string, ...args: string[]) {
  const env = { ...process.env, BUILD_OUT_DIR: '' }
  const { status, stdout, stderr } = spawnSync('bun', [resolve(root, file), ...args], { cwd, env, encoding: 'utf-8' })
  return { code: status, output: stdout + stderr }
}

describe('flux start', () => {
  it('sem build, diz para rodar o build', () => {
    const { code, output } = bun(folder, 'core/cli/index.ts', 'start')
    expect(code).toBe(1)
    expect(output).toContain('Rode `bun run build` antes')
    expect(output).not.toContain('Module not found')
  }, 60_000)

  it('com build, liga em produção no mesmo processo', () => {
    mkdirSync(join(folder, 'dist'))
    writeFileSync(join(folder, 'dist', 'index.js'), 'console.log("LIGOU", process.env.NODE_ENV)')
    const { code, output } = bun(folder, 'core/cli/index.ts', 'start')
    expect(output).toContain('LIGOU production')
    expect(code).toBe(0)
  }, 60_000)
})

describe('create-fluxstack com o comando escrito errado', () => {
  it.each(['upgrad', 'upgarde', 'Upgrade'])(
    '%s não cria um projeto',
    (name) => {
      const { code, output } = bun(folder, 'create-fluxstack.ts', name, '--no-install', '--no-git')
      expect(code).toBe(1)
      expect(output).toContain('Você quis dizer `upgrade`?')
      expect(output).toContain(`create-fluxstack ./${name}`)
      expect(existsSync(join(folder, name))).toBe(false)
    },
    60_000,
  )

  it('com ./ na frente é mesmo o nome do projeto', () => {
    const { code } = bun(folder, 'create-fluxstack.ts', './upgrad', '--no-install', '--no-git')
    expect(code).toBe(0)
    expect(existsSync(join(folder, 'upgrad', 'package.json'))).toBe(true)
  }, 60_000)
})

describe('flux plugin:deps', () => {
  let project: string
  beforeAll(() => {
    project = join(folder, 'com-plugins')
    mkdirSync(join(project, 'plugins', 'simples'), { recursive: true })
    writeFileSync(join(project, 'plugins', 'simples', 'index.ts'), "export default { name: 'outro-nome' }")
    writeFileSync(join(project, 'plugins', 'README.md'), 'não é plugin')
  })

  it('list: quantos plugins achou, e que nenhum pede dependência', () => {
    const { code, output } = bun(project, 'core/cli/index.ts', 'plugin:deps', 'list')
    expect(code).toBe(0)
    expect(output).toContain('1 plugin em plugins/, nenhum com dependências próprias')
  }, 60_000)

  it('list, install --dry-run e check leem o package.json do plugin', () => {
    const dir = join(project, 'plugins', 'pagamentos')
    mkdirSync(dir)
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ dependencies: { stripe: '^20.0.0' } }))
    const deps = (...args: string[]) => bun(project, 'core/cli/index.ts', 'plugin:deps', ...args).output
    expect(deps('list')).toMatch(/pagamentos[\s\S]*stripe@\^20\.0\.0/)
    expect(deps('install', '--dry-run')).toContain('1 dependência seria instalada')
    expect(deps('check')).toContain('Nenhum conflito')
    expect(deps('list', '--plugin', 'ausente')).toContain('Não há plugins/ausente')
  }, 60_000)
})

describe('os dois geradores de componente', () => {
  it('make:component saiu: não cria nada e diz para usar o make:live', () => {
    const project = join(folder, 'gerador')
    mkdirSync(project)
    const { code, output } = bun(project, 'core/cli/index.ts', 'make:component', 'Placar')
    expect(code).toBe(1)
    expect(output).toContain('make:component saiu na 1.27.0: use make:live')
    expect(existsSync(join(project, 'app/server/live/Placar.ts'))).toBe(false)
    // Só a linha que diz o que usar: a lista de todos os comandos a esconderia
    expect(output).not.toContain('Comandos:')
    expect(bun(root, 'core/cli/index.ts', 'help', 'make:live').output).not.toContain('make:component')
    const help = bun(root, 'core/cli/index.ts', 'help', 'make:component')
    expect(help.code).toBe(1)
    expect(help.output).toContain('make:component saiu na 1.27.0: use make:live')
    expect(help.output).not.toContain('Comandos:')
  }, 60_000)

  it('make:live e o apelido create:live criam o componente', () => {
    const project = join(folder, 'gerador-novo')
    mkdirSync(project)
    expect(bun(project, 'core/cli/index.ts', 'make:live', 'Placar').code).toBe(0)
    expect(existsSync(join(project, 'app/server/live/Placar.ts'))).toBe(true)
    expect(bun(project, 'core/cli/index.ts', 'create:live', 'Outro').code).toBe(0)
    expect(existsSync(join(project, 'app/server/live/Outro.ts'))).toBe(true)
  }, 60_000)

  it('o package.json do modelo não tem mais o script make:component', () => {
    const { scripts } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf-8')) as {
      scripts: Record<string, string>
    }
    expect(scripts['make:live']).toBe('bun run core/cli/index.ts make:live')
    expect(Object.entries(scripts).filter((entry) => entry.join(' ').includes('make:component'))).toEqual([])
  })

  it('a ajuda de cada um cita o outro', () => {
    expect(bun(root, 'core/cli/index.ts', 'help', 'make:live').output).toContain('generate component')
    expect(bun(root, 'core/cli/index.ts', 'help', 'generate').output).toContain('make:live')
  }, 60_000)
})
