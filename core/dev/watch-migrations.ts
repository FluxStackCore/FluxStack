import { existsSync, readdirSync, readFileSync, watch } from 'fs'
import { join, resolve } from 'path'
import { MIGRATIONS_DIR, migrationsInDatabase } from '@core/server/db/migrate'

interface Options {
  restart: () => void
  warn: (message: string) => void
  root?: string
}

function readMigrations(dir: string): Map<string, string> {
  if (!existsSync(dir)) return new Map()
  const names = readdirSync(dir).filter((name) => name.endsWith('.sql'))
  return new Map(names.map((name) => [name, readFileSync(join(dir, name), 'utf-8')]))
}

const editedNotice = (name: string) =>
  `${MIGRATIONS_DIR}/${name} já foi aplicada neste banco e não roda de novo: o que você mudou nela não vale. ` +
  'Escreva a mudança num arquivo novo. Se ela ainda não saiu da sua máquina, também dá para apagar o banco de ' +
  'desenvolvimento e ligar de novo. Guia: https://github.com/FluxStackCore/FluxStack/blob/main/LLMD/resources/database.md#migrações'

/**
 * Migração criada ou corrigida vale ao salvar: ninguém importa um `.sql`, então o `bun --watch` não o vê. Funciona também
 * com o servidor parado na tela de erro. A que o banco já aplicou não roda de novo: só avisa. Devolve como parar.
 */
export function watchMigrations({ restart, warn, root = process.cwd() }: Options): () => void {
  const dir = resolve(root, MIGRATIONS_DIR)
  if (!existsSync(dir)) return () => {}
  let seen = readMigrations(dir)
  let timer: ReturnType<typeof setTimeout> | undefined

  const check = () => {
    const now = readMigrations(dir)
    const changed = [...new Set([...seen.keys(), ...now.keys()])].filter((name) => seen.get(name) !== now.get(name))
    seen = now
    const applied = (name: string) => migrationsInDatabase().has(join(dir, name))
    for (const name of changed) if (applied(name) && now.has(name)) warn(editedNotice(name))
    if (changed.some((name) => !applied(name))) restart()
  }
  const watcher = watch(dir, () => {
    clearTimeout(timer)
    // O editor grava em mais de um passo.
    timer = setTimeout(check, 100)
  })
  return () => {
    clearTimeout(timer)
    watcher.close()
  }
}
