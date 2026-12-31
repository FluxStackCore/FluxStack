/** Religa o servidor do `bun run dev` por uma mudança num arquivo que o `bun --watch` não vê, como um `.sql`. */
import { readFileSync, writeFileSync } from 'fs'

const file = import.meta.filename

/** Regrava este arquivo, que ele vê, com o mesmo conteúdo. `r+`: sem esvaziá-lo antes, o Git e o editor não notam. */
export function restartDev(): void {
  writeFileSync(file, readFileSync(file), { flag: 'r+' })
}
