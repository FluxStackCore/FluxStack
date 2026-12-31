/** Do arquivo em pages/ ao endereço. Usado pela tabela de rotas e pelo build. */

/** '../pages/blog/[slug].tsx' → ['blog', '[slug]'] */
export function fileParts(file: string): string[] {
  return file
    .replace(/^.*?\/pages\//, '')
    .replace(/\.tsx$/, '')
    .normalize() // o macOS pode gravar `ç` como `c` + cedilha
    .split('/')
}

/** `(loja)`: grupo, uma pasta que organiza e tem telas próprias, mas não aparece no endereço. */
export const isGroup = (folder: string) => /^\(.+\)$/.test(folder)

/** Pastas que aparecem no endereço: `['(loja)', 'produto']` → `['produto']`. */
export const addressParts = (folders: string[]) => folders.filter((folder) => !isGroup(folder))

/** PascalCase (HomePage.tsx) é componente auxiliar; `_` reserva o nome. */
export const isPageFile = (parts: string[]) =>
  !/^[A-Z]/.test(parts.at(-1) ?? '') && !parts.some((part) => part.startsWith('_'))

/** O endereço de uma página, em partes: `(loja)/blog/index` → `['blog']`. */
export function pageParts(parts: string[]): string[] {
  const base = parts.at(-1) ?? ''
  const folders = addressParts(parts.slice(0, -1))
  return base === 'index' ? folders : [...folders, base]
}

/** Lança se duas páginas têm o mesmo endereço: só uma delas abriria. */
export function assertOnePagePerAddress(files: string[]): void {
  const seen = new Map<string, string>()
  for (const file of files) {
    const parts = fileParts(file)
    if (!isPageFile(parts)) continue
    const optional = parts.find((part) => part.startsWith('[['))
    if (optional) {
      throw new Error(
        `pages/${parts.join('/')}.tsx: \`${optional}\` não existe aqui. Use dois arquivos na mesma pasta: ` +
          `\`index.tsx\`, para o endereço sem nada depois, e \`${optional.replace(/^\[|\]$/g, '')}.tsx\`, para o resto.`,
      )
    }
    const address = `/${pageParts(parts)
      .map((part) => part.replace(/^\[\.\.\..+\]$/, '*').replace(/^\[.+\]$/, ':'))
      .join('/')}`
    const name = `pages/${parts.join('/')}.tsx`
    const other = seen.get(address)
    if (other) {
      throw new Error(
        `${other} e ${name} têm o mesmo endereço: /${pageParts(parts).join('/')}\n` +
          'Mude o nome de um deles. Pasta entre parênteses, como (loja), não aparece no endereço.',
      )
    }
    seen.set(address, name)
  }
}
