// `saveUpload` no Bun de verdade: o formulário é validado, o arquivo é gravado e sai pelo endereço devolvido.
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterAll, expect, it } from 'vitest'

const root = mkdtempSync(join(tmpdir(), 'fluxstack-save-upload-'))
afterAll(() => rmSync(root, { recursive: true, force: true }))

it('nos testes de um projeto, o arquivo vai para uma pasta temporária, que some no fim', () => {
  const script = `
    const { saveUpload } = await import(${JSON.stringify(resolve('app/server/action.ts'))})
    const { removeTestUploads, TEST_UPLOADS_DIR } = await import(${JSON.stringify(resolve('core/utils/test-uploads.ts'))})
    const { existsSync } = await import('node:fs')
    const url = await saveUpload(new File(['x'], 'x.txt', { type: 'text/plain' }), { folder: 'notas' })
    const name = url.replace('/api/uploads/', '/')
    const during = [existsSync(TEST_UPLOADS_DIR + name), existsSync('uploads' + name)]
    removeTestUploads()
    console.log(JSON.stringify({ during, after: existsSync(TEST_UPLOADS_DIR) }))
    process.exit()`
  const { STATIC_UPLOADS_DIR: _own, ...env } = process.env
  const output = execFileSync('bun', ['-e', script], {
    encoding: 'utf-8',
    timeout: 50_000,
    env: { ...env, NODE_ENV: 'test' },
  })
  expect(JSON.parse(output.trim().split('\n').at(-1) ?? '{}')).toEqual({ during: [true, false], after: false })
}, 60_000)

it('formulário com arquivo: grava com nome sorteado, na pasta que o servidor lê, e o endereço devolvido responde', () => {
  // Outra pasta que não `uploads/`: gravar e servir têm de olhar para a mesma variável.
  const folder = join(root, 'envios')
  const output = execFileSync('bun', ['tests/fixtures/save-upload.ts'], {
    encoding: 'utf-8',
    timeout: 50_000,
    env: { ...process.env, NODE_ENV: 'test', STATIC_UPLOADS_DIR: folder, PRIVATE_UPLOADS_DIR: join(root, 'privado') },
  })
  const result = JSON.parse(output.trim().split('\n').at(-1) ?? '{}')

  expect(result.url).toMatch(/^\/api\/uploads\/fotos\/[0-9a-f]{32}\.png$/)
  expect(result).toMatchObject({ status: 200, sameBytes: true, nosniff: 'nosniff' })
  expect(result.onDisk).toEqual([result.url.split('/').at(-1)])
  expect(result.refused).toEqual({ photo: 'Envie uma imagem de até 2 MB.' })

  expect(result.privately.key).toMatch(/^contratos\/[0-9a-f]{32}\.pdf$/)
  expect(result.privately).toMatchObject({
    owner: [200, 'contrato'],
    outside: [404, 'não existe'],
    missing: [404, 'não existe'],
    publicly: 404,
  })
  for (const answer of [result.privately.samePlace, result.privately.insidePublic])
    expect(answer).toContain('que é pública')

  expect(new Set(Object.values(result.folders))).toEqual(new Set(['recusada']))
  expect(existsSync(join(root, 'fora'))).toBe(false)

  expect(result.unknown).toMatch(/^\/api\/uploads\/[0-9a-f]{32}$/)
  expect(result.odd).toMatch(/^\/api\/uploads\/[0-9a-f]{32}$/)
  expect(result.withParameter).toMatch(/^\/api\/uploads\/[0-9a-f]{32}\.txt$/)
  // `fotos/` e os três arquivos sem pasta: nenhuma tentativa recusada deixou arquivo.
  expect(result.atRoot).toBe(4)
}, 60_000)
