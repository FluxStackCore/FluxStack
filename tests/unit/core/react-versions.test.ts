import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'

const { dependencies, devDependencies } = JSON.parse(readFileSync('package.json', 'utf-8'))
const all: Record<string, string> = { ...devDependencies, ...dependencies }

// As peças das páginas no servidor não seguem semver: uma versão nova sozinha pode quebrar todo projeto criado.
it('as peças do React ficam na mesma versão exata', () => {
  const versions = ['react', 'react-dom', 'react-server-dom-webpack'].map((name) => all[name])
  expect(new Set(versions).size).toBe(1)
  expect([...versions, all['@vitejs/plugin-rsc']]).toEqual(Array(4).fill(expect.stringMatching(/^\d+\.\d+\.\d+$/)))
})
