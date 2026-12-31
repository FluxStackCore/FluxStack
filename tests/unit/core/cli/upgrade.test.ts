import { describe, expect, it } from 'vitest'
import { upgradeArgs } from '@core/cli/commands/upgrade'

describe('flux upgrade', () => {
  it('chama o create-fluxstack da versão pedida, ou da última, com as mesmas opções', () => {
    expect(upgradeArgs(undefined, { 'dry-run': true, continue: false, from: '1.23.0' })).toEqual([
      'x',
      'create-fluxstack@latest',
      'upgrade',
      '--dry-run',
      '--from',
      '1.23.0',
    ])
    expect(upgradeArgs('99.0.0', {})).toEqual(['x', 'create-fluxstack@99.0.0', 'upgrade'])
  })

  it('recusa versão anterior e o que não é versão', () => {
    expect(() => upgradeArgs('1.23.2', {})).toThrow('already on')
    expect(() => upgradeArgs('latest; rm', {})).toThrow('1.25.0')
  })
})
