/** Confere os tipos do projeto num processo à parte, enquanto o build anda. */
import { execFile } from 'child_process'
import { existsSync } from 'fs'
import { join } from 'path'
import { installedPackage } from '../utils/installed-package'

export interface TypeCheckResult {
  /** O que o tsc escreveu; null se está tudo certo. */
  errors: string | null
  durationMs: number
}

/** null: o projeto não tem o TypeScript instalado, ou não tem tsconfig.json. */
export function startTypeCheck(cwd = process.cwd()): Promise<TypeCheckResult> | null {
  const typescript = installedPackage('typescript', cwd)
  if (!typescript || !existsSync(join(cwd, 'tsconfig.json'))) return null
  const startedAt = Date.now()
  // Guarda o que já conferiu: o build seguinte só olha o que mudou.
  const memory = join('node_modules', '.cache', 'fluxstack', 'build.tsbuildinfo')
  const args = [join(typescript, 'bin', 'tsc'), '--noEmit', '--pretty', 'false', '--incremental', '--tsBuildInfoFile', memory]
  return new Promise((resolve) => {
    execFile(process.execPath, args, { cwd, maxBuffer: 50_000_000 }, (error, stdout, stderr) => {
      resolve({
        errors: error && ((stdout + stderr).trim() || error.message),
        durationMs: Date.now() - startedAt,
      })
    })
  })
}
