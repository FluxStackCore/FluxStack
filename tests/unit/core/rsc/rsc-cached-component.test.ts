// Cache de trecho: precisa do React de servidor, então roda num processo do Bun.
import { describe, it, expect } from 'vitest'
import { execFileSync } from 'child_process'

describe('cachedComponent', () => {
  it('guarda o trecho por props, sai com a tag, não guarda erro e recusa children', () => {
    const stdout = execFileSync('bun', ['--conditions=react-server', 'tests/fixtures/cached-component.tsx'], {
      encoding: 'utf8',
    })
    expect(JSON.parse(stdout.trim().split('\n').at(-1) ?? '')).toEqual({
      runs: 4,
      out: [
        'montagem 1',
        'montagem 1',
        'montagem 2',
        'Error: banco fora',
        'montagem 4',
        "TypeError: cached('item'): argumento inválido: valor do tipo symbol não pode ser guardado",
      ],
    })
  }, 30_000)
})
