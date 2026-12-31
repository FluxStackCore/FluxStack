// Sobre o fundo escuro do modelo, gray-500 e gray-600 ficam abaixo de 4,5:1, o mínimo para ler (WCAG 1.4.3).
import { globSync, readFileSync } from 'node:fs'
import { expect, it } from 'vitest'

it('os textos das páginas têm contraste', () => {
  const files = globSync('app/client/src/**/*.tsx')
  expect(files.length).toBeGreaterThan(20)
  expect(files.filter((file) => /text-gray-[567]00/.test(readFileSync(file, 'utf8')))).toEqual([])
})
