import { randomBytes } from 'crypto'
import { rename, unlink, writeFile } from 'fs/promises'

/** No Windows, um arquivo que alguém está lendo não pode ser trocado naquele instante. */
const IN_USE = new Set(['EPERM', 'EACCES', 'EBUSY'])
const ATTEMPTS = 50

/** Grava ao lado e troca de nome: uma queda no meio deixa o arquivo antigo ou o novo, nunca um pela metade. */
export async function writeAtomic(file: string, data: string): Promise<void> {
  const temp = `${file}.${randomBytes(6).toString('hex')}.tmp`
  try {
    await writeFile(temp, data, 'utf8')
    for (let attempt = 1; ; attempt++) {
      try {
        return await rename(temp, file)
      } catch (error) {
        if (attempt >= ATTEMPTS || !IN_USE.has((error as NodeJS.ErrnoException).code ?? '')) throw error
        await new Promise((resolve) => setTimeout(resolve, Math.random() * Math.min(attempt * 2, 20)))
      }
    }
  } catch (error) {
    await unlink(temp).catch(() => {})
    throw error
  }
}
