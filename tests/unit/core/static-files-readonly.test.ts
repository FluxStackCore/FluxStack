// @vitest-environment node
import { mkdtempSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterAll, expect, it, vi } from 'vitest'

const dir = mkdtempSync(join(tmpdir(), 'fluxstack-readonly-'))
// Um arquivo no lugar da pasta: criar qualquer coisa abaixo dele falha, como num container sem escrita.
writeFileSync(join(dir, 'app'), '')
afterAll(() => rmSync(dir, { recursive: true, force: true }))

vi.mock('@core/config/system/index', () => ({
  pluginsConfig: {
    staticFilesEnabled: true,
    staticPublicDir: join(dir, 'app/public'),
    staticUploadsDir: join(dir, 'app/uploads'),
    staticCacheMaxAge: 60,
    staticEnablePublic: true,
    staticEnableUploads: true,
  },
}))

it('sem permissão para criar as pastas, o servidor sobe e avisa', async () => {
  const { staticFilesPlugin } = await import('@core/server/plugins/static-files-plugin')
  const routes: string[] = []
  const warn = vi.fn()
  await staticFilesPlugin.setup!({
    app: { get: (path: string) => routes.push(path) },
    logger: { debug() {}, warn },
  } as never)
  expect(routes).toEqual(['/api/static/*', '/api/uploads/*'])
  expect(warn).toHaveBeenCalledTimes(2)
})
