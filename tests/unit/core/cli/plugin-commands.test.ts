import { spawnSync } from 'node:child_process'
import { describe, expect, it } from 'vitest'

/** Roda o CLI de verdade: o defeito estava entre o registro de comandos e o Commander. */
function flux(...args: string[]) {
  const result = spawnSync('bun', ['core/cli/index.ts', ...args], { encoding: 'utf-8', timeout: 60_000 })
  return { code: result.status, stdout: result.stdout, output: result.stdout + result.stderr }
}

describe('flux plugin:*', () => {
  it('plugin:add recebe o nome digitado', () => {
    const { code, output } = flux('plugin:add', 'nome-invalido')
    expect(output).toContain('Invalid plugin name: nome-invalido')
    expect(code).toBe(1)
  }, 60_000)

  it('plugin:remove recebe o nome e as opções digitadas', () => {
    const { output } = flux('plugin:remove', 'fluxstack-plugin-ausente', '--skip-confirmation', '--keep-installed')
    expect(output).toContain('fluxstack-plugin-ausente')
    expect(output).not.toMatch(/unknown option/i)
  }, 60_000)

  it('plugin:list aceita --json', () => {
    const { code, stdout } = flux('plugin:list', '--json')
    expect(code).toBe(0)
    expect(JSON.parse(stdout)).toHaveProperty('config')
  }, 60_000)

  it('plugin:deps list aceita --plugin', () => {
    const { code, output } = flux('plugin:deps', 'list', '--plugin', 'plugin-ausente')
    expect(code).toBe(0)
    expect(output).not.toMatch(/too many arguments|unknown option/i)
  }, 60_000)
})

describe('flux', () => {
  it('comando inexistente sai com código 1', () => {
    expect(flux('nao-existe').code).toBe(1)
  }, 60_000)
})
