/**
 * O caminho como está no disco: `/foto%20nova.png` → `/foto nova.png`. Decodifica uma vez só.
 * `null` se está malformado ou traz `\` ou byte nulo, que só servem para confundir a conferência.
 */
export function decodePath(path: string): string | null {
  try {
    const decoded = decodeURIComponent(path)
    return decoded.includes('\0') || decoded.includes('\\') ? null : decoded
  } catch {
    return null
  }
}
