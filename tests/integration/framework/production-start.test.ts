// Um projeto recém-criado liga em produção com o .env que veio nele, sem segredo nenhum para inventar.
import { spawn } from 'node:child_process'
import { expect, it } from 'vitest'

function start(env: Record<string, string>): Promise<{ code: number | null; output: string }> {
  const script = `const { FluxStackFramework } = await import('@core/framework/server')
    await new FluxStackFramework().listen(() => { console.log('LIGOU'); process.exit(0) })`
  const { JWT_SECRET: _jwt, APP_SESSION_SECRET: _session, ...inherited } = process.env
  const child = spawn('bun', ['-e', script], {
    env: { ...inherited, NODE_ENV: 'production', PORT: '4619', ...env },
  })
  let output = ''
  child.stdout.on('data', (text) => (output += text))
  child.stderr.on('data', (text) => (output += text))
  return new Promise((resolve) => child.once('close', (code) => resolve({ code, output })))
}

it('produção liga sem JWT_SECRET nem APP_SESSION_SECRET', async () => {
  const { code, output } = await start({})
  expect(output).toContain('LIGOU')
  expect(output).not.toContain('não lê mais')
  expect(code).toBe(0)
}, 60_000)

it('se ainda estão no .env, liga e avisa que não servem para nada', async () => {
  const { output } = await start({ JWT_SECRET: 'segredo', APP_SESSION_SECRET: 'segredo', MAIL_HOST: 'smtp.site.com' })
  expect(output).toContain('LIGOU')
  expect(output).toContain('APP_SESSION_SECRET, JWT_SECRET, MAIL_HOST')
}, 60_000)
