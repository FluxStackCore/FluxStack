#!/usr/bin/env bun
// Catraca de tipagem rígida (roda no CI):
//  1. core/ do framework com opções além do `strict` — o app fica de fora, para
//     o código de exemplo não precisar de `override` e `| undefined` em tudo;
//  2. os testes unitários, que o tsconfig principal exclui.

import { join } from 'path'

const ROOT = join(import.meta.dirname, '..')

/** O `tsc` de quem usa o pacote `fluxstack` confere o core com as regras do projeto: as daqui são mais duras. */
export const CORE_FLAGS = [
  '--noUncheckedIndexedAccess',
  '--exactOptionalPropertyTypes',
  '--noImplicitOverride',
  '--noImplicitReturns',
  '--noUnusedLocals',
  '--noUnusedParameters',
  '--allowUnreachableCode',
  'false',
]

async function tsc(label: string, args: string[], keep: (line: string) => boolean): Promise<boolean> {
  const proc = Bun.spawn(['bunx', 'tsc', '--noEmit', '--pretty', 'false', ...args], {
    cwd: ROOT,
    stdout: 'pipe',
    stderr: 'inherit',
  })
  const output = await new Response(proc.stdout).text()
  const exitCode = await proc.exited
  const all = output.split(/\r?\n/).filter((line) => /error TS\d+/.test(line))
  // Falha sem erro de tipo reconhecível (tsc não rodou, tsconfig inválido): não passar calado.
  const errors =
    exitCode !== 0 && all.length === 0 ? [output.trim() || `tsc saiu com código ${exitCode}`] : all.filter(keep)
  console.log(`${errors.length === 0 ? '✓' : '✗'} ${label}: ${errors.length} erro(s)`)
  for (const line of errors) console.log(`    ${line}`)
  return errors.length === 0
}

if (import.meta.main) {
  const results = await Promise.all([
    tsc('core/ (rígido)', CORE_FLAGS, (line) => line.startsWith('core/')),
    tsc('tests/unit', ['-p', 'tsconfig.tests.json'], () => true),
  ])
  process.exit(results.every(Boolean) ? 0 : 1)
}
