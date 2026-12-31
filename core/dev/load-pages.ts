/**
 * No dev, uma página que não compila derruba só a si mesma. O build importa todas de uma vez (framework/routes.ts), e
 * ali um erro precisa mesmo parar tudo.
 */
type PageModule = { default: unknown }

export async function loadPages(
  files: Record<string, () => Promise<PageModule>>,
): Promise<Record<string, PageModule & { nav?: false }>> {
  const load = async ([file, read]: [string, () => Promise<PageModule>]) => {
    try {
      return [file, await read()] as const
    } catch (error) {
      const Broken = () => {
        throw error
      }
      return [file, { default: Broken, nav: false }] as const
    }
  }
  return Object.fromEntries(await Promise.all(Object.entries(files).map(load)))
}
