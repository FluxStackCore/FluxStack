/** Onde os testes gravam os envios (`saveUpload`): fora de `uploads/`, numa pasta de cada execução. */
import { rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

export const TEST_UPLOADS_DIR = join(tmpdir(), `fluxstack-test-uploads-${process.pid}`)

/** Chamada por tests/setup.ts quando os testes terminam: o `bun test` não avisa o processo de que está saindo. */
export const removeTestUploads = (): void => {
  for (const dir of [TEST_UPLOADS_DIR, `${TEST_UPLOADS_DIR}-private`]) rmSync(dir, { recursive: true, force: true })
}
