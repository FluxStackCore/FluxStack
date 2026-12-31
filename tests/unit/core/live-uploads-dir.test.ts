import { execFileSync } from 'node:child_process'
import { mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterAll, expect, it } from 'vitest'

const folder = mkdtempSync(join(tmpdir(), 'flux-envios-'))
afterAll(() => rmSync(folder, { recursive: true, force: true }))

// O servidor Live de verdade, no Bun: a variável tem de valer onde o arquivo é gravado, e não só onde é lido.
const script = `
  const { Elysia } = await import('elysia')
  const { liveComponentsPlugin } = await import(${JSON.stringify(resolve('core/server/live/websocket-plugin.ts'))})
  const { getLiveServer } = await import(${JSON.stringify(resolve('core/server/live/live-server.ts'))})
  await liveComponentsPlugin.setup({ app: new Elysia(), logger: { debug() {}, info() {}, warn() {}, error() {} } })
  const uploads = getLiveServer().fileUploadManager
  const file = { componentId: 'c', uploadId: 'u', filename: 'nota.txt', fileType: 'text/plain', fileSize: 2, chunkSize: 64 }
  const limits = { maxSize: 100, types: ['text/plain'], extensions: ['.txt'] }
  const started = await uploads.startUpload(file, undefined, 'x', limits)
  const sent = await uploads.receiveChunk({ ...file, chunkIndex: 0, totalChunks: 1, data: btoa('oi') }, null, 'x')
  const done = await uploads.completeUpload({ uploadId: 'u' }, 'x')
  console.log(JSON.stringify({ started, sent, done }))
  process.exit()`

it('STATIC_UPLOADS_DIR vale também para gravar', () => {
  const output = execFileSync('bun', ['-e', script], {
    encoding: 'utf-8',
    timeout: 50_000,
    env: { ...process.env, NODE_ENV: 'test', STATIC_UPLOADS_DIR: folder },
  })
  expect(output).toContain('"fileUrl":"/api/uploads/')
  expect(readdirSync(folder)).toHaveLength(1)
}, 60_000)
