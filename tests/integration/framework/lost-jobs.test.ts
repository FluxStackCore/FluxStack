// Uma tarefa criada fora do servidor, com a fila na memória, nunca roda: quem a criou precisa saber.
import { spawnSync } from 'node:child_process'
import { expect, it } from 'vitest'

const run = (mode: string) => {
  const { status, stdout, stderr } = spawnSync('bun', ['tests/fixtures/lost-jobs.ts', mode], {
    env: { ...process.env, NODE_ENV: 'production' },
    encoding: 'utf8',
  })
  return { status, output: stdout + stderr }
}

it.each(['script', 'exit'])(
  '%s: avisa quantas se perderam e termina com erro',
  (mode) => {
    const { status, output } = run(mode)
    expect(output).toContain('2 tarefa(s) não vão rodar (aviso)')
    expect(status).toBe(1)
  },
  30_000,
)

it('num servidor elas rodam, sem aviso', () => {
  const { status, output } = run('servidor')
  expect(output.match(/rodou/g)).toHaveLength(2)
  expect(output).not.toContain('não vão rodar')
  expect(status).toBe(0)
}, 30_000)
