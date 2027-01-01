/** Os erros de tipo no terminal do dev. Fica fora do servidor, que reinicia a cada mudança e o faria recomeçar. */
import { spawn, type ChildProcess } from 'child_process'
import chalk from 'chalk'
import { existsSync } from 'fs'
import { constants, setPriority } from 'os'
import { join } from 'path'
import { installedPackage } from '../utils/installed-package'

/** As primeiras páginas têm preferência. */
const WAIT_MS = 4000
const MAX_SHOWN = 10

/** `app/x.ts(7,20): error TS2339: mensagem`; as linhas recuadas abaixo são detalhes dela. */
const ERROR = /^(.+?)\((\d+),(\d+)\): error (TS\d+): (.+)$/
/** Erro de escrita: o servidor e o Vite já o contam, com o trecho. */
const SYNTAX = /^TS(?:1\d{3}|1700[28])$/
const DONE = /Found (\d+) errors?\. Watching/

/** Lê a saída do tsc e escreve um resumo por rodada: os erros, ou que eles acabaram. */
export function typeReporter(write: (text: string) => void): (output: string) => void {
  let rest = ''
  let errors: string[] = []
  let hadErrors = false
  return (output) => {
    const lines = (rest + output).split(/\r?\n/)
    rest = lines.pop() ?? ''
    for (const line of lines) {
      const [, file = '', row, column, code = '', message] = ERROR.exec(line) ?? []
      // A lista que o `@fluxstack/live` escreve em app/server/live é regravada sozinha: por um instante cita um
      // arquivo que acabou de sair.
      if (file && !SYNTAX.test(code) && !file.includes('auto-generated-')) {
        const place = chalk.cyan(`${file.replace(/\\/g, '/')}:${row}:${column}`)
        errors.push(`  ${chalk.yellow('⚠')} Tipo: ${message} ${chalk.dim(code)}\n    ${place}`)
      }
      if (!DONE.test(line)) continue
      if (errors.length > 0) {
        const more = errors.length - MAX_SHOWN
        write(
          [...errors.slice(0, MAX_SHOWN), ...(more > 0 ? [`    e mais ${more}: bunx tsc --noEmit`] : [])].join('\n'),
        )
      } else if (hadErrors) write(`  ${chalk.green('✓')} Tipos certos`)
      hadErrors = errors.length > 0
      errors = []
    }
  }
}

/** Devolve como parar. Sem o TypeScript instalado, não faz nada. */
export function watchTypes(cwd = process.cwd()): () => void {
  const typescript = installedPackage('typescript', cwd)
  if (!typescript || !existsSync(join(cwd, 'tsconfig.json'))) return () => {}
  let child: ChildProcess | undefined
  const timer = setTimeout(() => {
    const memory = join('node_modules', '.cache', 'fluxstack', 'dev.tsbuildinfo')
    const tsc = join(typescript, 'bin', 'tsc')
    const args = [tsc, '--noEmit', '--watch', '--preserveWatchOutput', '--pretty', 'false', '--incremental']
    child = spawn(process.execPath, [...args, '--tsBuildInfoFile', memory], {
      cwd,
      stdio: ['ignore', 'pipe', 'ignore'],
    })
    if (child.pid) setPriority(child.pid, constants.priority.PRIORITY_BELOW_NORMAL)
    const report = typeReporter(console.log)
    child.stdout?.setEncoding('utf8').on('data', report)
  }, WAIT_MS)
  return () => {
    clearTimeout(timer)
    child?.kill()
  }
}
