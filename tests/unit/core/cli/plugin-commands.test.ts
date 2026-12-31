import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { devEnv } from '@core/cli/commands/dev'
import { filesUsing } from '@core/cli/commands/plugin-usage'

/** Roda o CLI de verdade: o defeito estava entre o registro de comandos e o Commander. */
function flux(...args: string[]) {
  const result = spawnSync('bun', ['core/cli/index.ts', ...args], { encoding: 'utf-8', timeout: 60_000 })
  return { code: result.status, stdout: result.stdout, output: result.stdout + result.stderr }
}

describe('flux plugin:*', () => {
  it('plugin:add recebe o nome digitado', () => {
    const { code, output } = flux('plugin:add', 'nome-invalido')
    expect(output).toContain('Nome de plugin inválido: nome-invalido')
    expect(code).toBe(1)
  }, 60_000)

  it('plugin:remove recebe o nome e as opções digitadas', () => {
    const { output } = flux('plugin:remove', 'fluxstack-plugin-ausente', '--skip-confirmation', '--keep-installed')
    expect(output).toContain('fluxstack-plugin-ausente')
    expect(output).not.toMatch(/opção desconhecida/i)
  }, 60_000)

  it('plugin:list aceita --json', () => {
    const { code, stdout } = flux('plugin:list', '--json')
    expect(code).toBe(0)
    const info = JSON.parse(stdout)
    expect(info).toHaveProperty('whitelisted')
    // Biblioteca para escrever plugins, não um plugin a liberar
    expect(info.installed).not.toContain('@fluxstack/plugin-kit')
  }, 60_000)

  it('make:plugin recusa nome que não serve para uma variável', () => {
    expect(flux('make:plugin', '2fa')).toMatchObject({
      code: 1,
      output: expect.stringContaining('começa com uma letra'),
    })
    expect(existsSync('plugins/2fa')).toBe(false)
  }, 60_000)

  it('plugin:deps só oferece o que faz', () => {
    expect(flux('plugin:deps').output).not.toContain('clean')
    expect(flux('plugin:deps', 'clean').code).toBe(1)
  }, 60_000)

  it('plugin:deps list aceita --plugin', () => {
    const { code, output } = flux('plugin:deps', 'list', '--plugin', 'plugin-ausente')
    expect(code).toBe(0)
    expect(output).not.toMatch(/too many arguments|unknown option/i)
  }, 60_000)
})

describe('flux em CI', () => {
  it('--template desconhecido é erro, com os que existem', () => {
    const { code, output } = flux('generate', 'component', 'Nada', '--template', 'errado')
    expect(code).toBe(1)
    expect(output).toContain('basic, functional, page, form, full')
  }, 60_000)

  it('sem terminal para confirmar, o plugin não é tirado nem o comando sai com 0', () => {
    const result = spawnSync('bun', ['core/cli/index.ts', 'plugin:remove', 'fluxstack-plugin-ausente'], {
      encoding: 'utf-8',
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    expect(result.stdout + result.stderr).toContain('--skip-confirmation')
    expect(result.status).toBe(1)
  }, 60_000)
})

describe('flux dev', () => {
  it('--frontend-only com RSC diz o que usar, em vez de ligar um servidor que só responde 404', () => {
    const { code, output } = flux('dev', '--frontend-only')
    expect(code).toBe(1)
    expect(output).toContain('Use bun run dev')
  }, 60_000)

  it('--port e --frontend-port chegam nas variáveis que o servidor e o Vite leem', () => {
    expect(devEnv({ port: 4000, 'frontend-port': 8080, 'backend-only': true })).toEqual({
      PORT: '4000',
      VITE_PORT: '8080',
      FLUXSTACK_MODE: 'backend-only',
    })
  })
})

describe('flux', () => {
  it('comando inexistente sai com código 1', () => {
    expect(flux('nao-existe').code).toBe(1)
  }, 60_000)
})

describe('plugin fora do modelo', () => {
  it('config/ e core/ não dependem de plugin opcional: sem ele, a CLI, o dev e o build param', () => {
    for (const dir of ['config', 'core', 'app']) expect(filesUsing('@fluxstack/plugin-crypto-auth', dir)).toEqual([])
  })

  it('o plugin de CSRF, que vem no projeto, só é citado onde o projeto o registra', async () => {
    const { SOURCE_DIRS } = await import('@core/cli/commands/plugin-usage')
    const users = SOURCE_DIRS.flatMap((dir) => filesUsing('@fluxstack/plugin-csrf-protection', dir))
    expect(users.map((file) => basename(file))).toEqual(['index.ts'])
  })

  it('filesUsing acha imports do pacote e dos subcaminhos dele, e só isso', () => {
    const root = mkdtempSync(join(tmpdir(), 'fluxstack-uso-'))
    try {
      mkdirSync(join(root, 'app/node_modules'), { recursive: true })
      writeFileSync(join(root, 'app/a.ts'), `import { p } from '@acme/fplugin-x'`)
      writeFileSync(join(root, 'app/b.tsx'), `export * from "@acme/fplugin-x/client"`)
      writeFileSync(join(root, 'app/c.ts'), `// @acme/fplugin-x\nimport '@acme/fplugin-xyz'`)
      writeFileSync(join(root, 'app/node_modules/d.ts'), `import '@acme/fplugin-x'`)
      expect(filesUsing('@acme/fplugin-x', join(root, 'app')).map((file) => basename(file))).toEqual(['a.ts', 'b.tsx'])
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  it('plugin:remove recusa um plugin ainda importado, e diz onde', () => {
    const { code, output } = flux('plugin:remove', '@fluxstack/plugin-csrf-protection', '--skip-confirmation')
    expect(code).toBe(1)
    expect(output.replaceAll('\\', '/')).toContain('app/server/index.ts')
    expect(readFileSync('package.json', 'utf-8')).toContain('@fluxstack/plugin-csrf-protection')
  }, 60_000)
})
