// biome-ignore lint/suspicious/noControlCharactersInRegex: remover códigos ANSI (ESC) é intencional
const ANSI = /\u001b\[[0-9;]*m/g

/** `LOG_FORMAT=json`: uma linha por registro, para o coletor de logs separar os campos. */
export function formatJsonLine(level: string, message: string, fields: Record<string, unknown> = {}): string {
  return JSON.stringify({ time: new Date().toISOString(), level, message: message.replace(ANSI, ''), ...fields })
}
