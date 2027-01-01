// O `vite build` tem de rodar no Bun. Com `bunx vite`, quem rodava era o Node, quando havia um instalado, e o Node
// recusa TypeScript vindo de node_modules (ERR_UNSUPPORTED_NODE_MODULES_TYPE_STRIPPING), que é onde o framework
// vai estar (FluxStackCore/FluxStack#116). Enquanto o core mora no projeto, nada mais acusa a volta.
import { execFileSync } from 'child_process'
import { delimiter, dirname } from 'path'
import { expect, it } from 'vitest'

// O Vitest roda no Node: a pasta dele vai para a frente do PATH, e é esse Node que o `bunx vite` acharia.
const underNode = process.versions.bun === undefined

it.skipIf(!underNode)(
  'o vite build roda no Bun, mesmo com um Node no PATH',
  () => {
    const name = Object.keys(process.env).find((key) => key.toUpperCase() === 'PATH') ?? 'PATH'
    const env = { ...process.env, [name]: `${dirname(process.execPath)}${delimiter}${process.env[name] ?? ''}` }
    expect(execFileSync('node', ['-p', 'process.versions.bun ?? "node"'], { env, encoding: 'utf-8' }).trim()).toBe(
      'node',
    )
    const output = execFileSync('bun', ['tests/fixtures/vite-runtime.ts'], { env, encoding: 'utf-8' })
    expect(output).toContain('RUNTIME=bun')
  },
  60_000,
)
