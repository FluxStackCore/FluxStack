import { expect, it } from 'vitest'
import { bunProblem } from '@core/cli/bun-version'

it.each(['1.4.0', '1.5.2', '1.10.0', '2.0.0', '1.4.0-canary.3'])('Bun %s serve', (version) => {
  expect(bunProblem(version)).toBeUndefined()
})

it.each(['1.2.23', '1.3.13', '0.8.1'])('Bun %s: diz a versão que há, a que precisa e o comando', (version) => {
  const problem = bunProblem(version)
  for (const part of [version, '1.4', 'bun upgrade']) expect(problem).toContain(part)
})
