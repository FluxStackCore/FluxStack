import { $ } from 'bun'

/** O motivo da falha: num comando do `$`, a mensagem do erro só traz o código de saída. */
export function shellReason(error: unknown): string {
  if (error instanceof $.ShellError) return error.stderr.toString().trim() || error.message
  return error instanceof Error ? error.message : String(error)
}

/** Em CI ou script, o `prompt` responde vazio, e o comando sairia com 0 sem ter feito nada. */
export function requireTerminal(): void {
  if (!process.stdin.isTTY) throw new Error('No terminal to confirm. Run again with --skip-confirmation')
}
