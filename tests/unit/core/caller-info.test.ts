import { expect, it } from 'vitest'
import { getCallerInfo } from '@core/utils/logger/stack-trace'

// Fica fora de uma pasta `logger/`: arquivos com esse nome não contam como quem chamou.
const log = () => getCallerInfo()
const app = () => log()

it('não muda como as pilhas de erro são montadas no resto do processo', () => {
  const before = Error.prepareStackTrace
  for (let i = 0; i < 3; i++) expect(app().file).toContain('caller-info')
  expect(Error.prepareStackTrace).toBe(before)
  expect(new Error('x').stack).toBeTypeOf('string')
})
