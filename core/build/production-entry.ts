import { existsSync, renameSync, writeFileSync } from 'fs'
import { join } from 'path'

/**
 * O build é sempre de produção. Sem isto, `bun dist/index.js` sem NODE_ENV (ou com o `.env` de
 * desenvolvimento) ligaria o Vite e os logins de teste no servidor. Fica num arquivo à parte porque
 * os imports rodam antes de qualquer linha do próprio arquivo.
 */
export function writeProductionEntry(outDir: string): void {
  renameSync(join(outDir, 'index.js'), join(outDir, 'server.js'))
  if (existsSync(join(outDir, 'index.js.map'))) renameSync(join(outDir, 'index.js.map'), join(outDir, 'server.js.map'))
  writeFileSync(join(outDir, 'index.js'), "process.env.NODE_ENV = 'production'\nawait import('./server.js')\n")
}
