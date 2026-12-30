/**
 * Uma instância por processo, mesmo que o módulo seja carregado mais de uma vez: páginas e Server Actions
 * rodam numa cópia própria do código do servidor. Use para conexões de banco, filas e o que guarda estado.
 *
 *   export const db = () => processSingleton('db', () => new Database('app.sqlite'))
 */
export function processSingleton<T>(name: string, create: () => T): T {
  const slots = globalThis as unknown as Record<symbol, T | undefined>
  return (slots[Symbol.for(`fluxstack.${name}`)] ??= create())
}
