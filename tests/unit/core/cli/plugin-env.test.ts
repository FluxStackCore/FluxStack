import { describe, expect, it } from 'vitest'
import { allowPlugin } from '@core/cli/commands/plugin-env'

describe('plugin:add no .env', () => {
  it('só mexe em PLUGINS_ALLOWED', () => {
    expect(allowPlugin('PORT=3000', 'fplugin-a')).toBe('PORT=3000\nPLUGINS_ALLOWED=fplugin-a\n')
    expect(allowPlugin('', 'fplugin-a')).toBe('PLUGINS_ALLOWED=fplugin-a\n')
  })

  it('acrescenta à lista, sem repetir', () => {
    const env = allowPlugin('PLUGINS_ALLOWED=fplugin-a\nPORT=3000\n', 'fplugin-b')
    expect(env).toBe('PLUGINS_ALLOWED=fplugin-a,fplugin-b\nPORT=3000\n')
    expect(allowPlugin(env, 'fplugin-b')).toBe(env)
  })
})
