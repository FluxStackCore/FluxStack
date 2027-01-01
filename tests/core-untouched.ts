// A suíte não escreve em core/: o framework vai virar um pacote em node_modules, onde nada deve ser gravado
// (FluxStackCore/FluxStack#116). Roda antes e depois de todos os testes (`globalSetup` do vitest.config.ts).
import { readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import type { TestProject } from 'vitest/node'

const CORE = join(import.meta.dirname, '../core')

/** As listas que ficavam em core/ até a 1.26: sair é o certo (core/build/live-files.ts); voltar, não. */
const OLD_LIST = /auto-generated-(components|rooms)\.ts$/

/** Cada arquivo, com a hora da última gravação e o tamanho. */
function snapshot(): Map<string, string> {
  const files = new Map<string, string>()
  for (const name of readdirSync(CORE, { recursive: true, encoding: 'utf8' })) {
    const stat = statSync(join(CORE, name), { throwIfNoEntry: false })
    if (stat?.isFile()) files.set(name.replaceAll('\\', '/'), `${stat.mtimeMs} ${stat.size}`)
  }
  return files
}

export default function setup(project: TestProject): (() => void) | undefined {
  // Com o `vitest` vigiando, quem grava em core/ é quem está programando.
  if (project.vitest.config.watch) return undefined
  const before = snapshot()
  return () => {
    const after = snapshot()
    const written = [...new Set([...before.keys(), ...after.keys()])].filter(
      (name) => before.get(name) !== after.get(name) && !(OLD_LIST.test(name) && !after.has(name)),
    )
    if (written.length === 0) return
    throw new Error(
      `Os testes gravaram em core/ (ou alguém editou estes arquivos enquanto eles rodavam):\n` +
        written.map((name) => `  core/${name}`).join('\n') +
        '\nO que o dev e o build geram vai para .fluxstack/, na raiz do projeto: ver core/utils/generated-dir.ts.',
    )
  }
}
