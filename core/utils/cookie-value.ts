/** O valor de um cookie como foi gravado: sem as aspas em volta e decodificado. Igual no navegador e no servidor. */
export function cookieValue(raw: string): string {
  const value = raw.trim().replace(/^"(.*)"$/, '$1')
  try {
    return decodeURIComponent(value)
  } catch {
    return value
  }
}
