/**
 * No Windows e no macOS, `PRIVADO/a.txt`, `privado::$DATA` e `PRIVAD~1` abrem o arquivo de `privado`, e uma regra escrita
 * para `privado` (core/server/proxy.ts) não reconheceria o pedido. Vale só o nome como está no disco.
 */
import { lstat, readdir, realpath } from 'fs/promises'
import { basename, join, sep } from 'path'

/** No Linux um nome só tem uma escrita: nada a conferir. */
const MANY_SPELLINGS = process.platform === 'win32' || process.platform === 'darwin'

/** O macOS pode guardar `ç` como `c` + cedilha. O `proxy` vê sempre a forma junta. */
const same = (a: string, b: string) => a.normalize() === b.normalize()

const realFolders = new Map<string, Promise<string>>()

/** `path` está dentro de `folder`, e cada nome nele é o de verdade? Lança se o arquivo não existe. */
export async function isExactPath(folder: string, path: string): Promise<boolean> {
  if (!MANY_SPELLINGS) return true
  let real = realFolders.get(folder)
  if (!real) {
    real = realpath(folder)
    real.catch(() => realFolders.delete(folder)) // a pasta pode ser criada depois
    realFolders.set(folder, real)
  }
  const inside = path.slice(folder.length + 1)
  // O caso comum: uma consulta ao disco.
  if (same(await realpath(path), join(await real, inside))) return true

  // Nome trocado, ou um link no caminho, de que o realpath dá o destino.
  let parent = folder
  for (const name of inside.split(sep)) {
    const next = join(parent, name)
    const exact = (await lstat(next)).isSymbolicLink()
      ? (await readdir(parent)).some((entry) => same(entry, name))
      : same(basename(await realpath(next)), name)
    if (!exact) return false
    parent = next
  }
  return true
}
