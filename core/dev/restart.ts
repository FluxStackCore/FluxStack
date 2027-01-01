/** Religa o servidor do `bun run dev` por uma mudança num arquivo que o `bun --watch` não vê, como um `.sql`. */
import { existsSync, readFileSync, writeFileSync } from 'fs'
import { join } from 'path'
import { pathToFileURL } from 'url'
import { generatedDir } from '../utils/generated-dir'

// No projeto, e não aqui: o framework não escreve na própria pasta, e em node_modules o `bun --watch` nem a vigia.
const file = join(generatedDir(), 'dev-restart.ts')
if (!existsSync(file)) writeFileSync(file, '// Regravado pelo dev para religar o servidor. Não edite.\nexport {}\n')
// Ele só vigia o que o servidor importou.
await import(/* @vite-ignore */ pathToFileURL(file).href)

/** Regrava o arquivo, que ele vê, com o mesmo conteúdo. `r+`: sem esvaziá-lo antes. */
export function restartDev(): void {
  writeFileSync(file, readFileSync(file), { flag: 'r+' })
}
