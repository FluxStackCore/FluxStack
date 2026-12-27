import { spawnSync } from 'node:child_process'
import { describe, expect, it } from 'vitest'
import { devEnv } from '@core/cli/commands/dev'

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
    const info = JSON.parse(stdout)
    expect(info).toHaveProperty('whitelisted')
    // Biblioteca para escrever plugins, não um plugin a liberar
    expect(info.installed).not.toContain('@fluxstack/plugin-kit')
  }, 60_000)

  it('plugin:deps list aceita --plugin', () => {
    const { code, output } = flux('plugin:deps', 'list', '--plugin', 'plugin-ausente')
    expect(code).toBe(0)
    expect(output).not.toMatch(/too many arguments|unknown option/i)
  }, 60_000)
})

describe('flux dev', () => {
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
