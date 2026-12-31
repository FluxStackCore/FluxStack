// Roda no Bun (ver tests/integration/uploads/save-upload.test.ts): o formulário inteiro, do FormData ao arquivo servido.
import { readdirSync } from 'node:fs'
import { Elysia } from 'elysia'
import { parseInput, saveUpload, t } from '@server/action'
import { staticFilesPlugin } from '@core/server/plugins/static-files-plugin'

const Profile = t.Object({
  name: t.String({ minLength: 1 }),
  photo: t.Optional(t.File({ type: 'image', maxSize: '2m', error: 'Envie uma imagem de até 2 MB.' })),
})

const app = new Elysia()
await staticFilesPlugin.setup?.({ app, logger: { debug() {}, info() {}, warn() {}, error() {} } } as never)

const PNG = Uint8Array.from(
  atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='),
  (c) => c.charCodeAt(0),
)

const form = new FormData()
form.set('name', 'Ana')
form.set('photo', new File([PNG], '../../maldade.php', { type: 'image/png' }))
const input = parseInput(Profile, form)
if (!input.ok || !input.data.photo) throw new Error(`entrada recusada: ${JSON.stringify(input)}`)
const url = await saveUpload(input.data.photo, { folder: 'fotos' })
const served = await app.handle(new Request(`http://app.test${url}`))

const refused = parseInput(
  Profile,
  (() => {
    const bad = new FormData()
    bad.set('name', 'Ana')
    bad.set('photo', new File(['<script>'], 'a.html', { type: 'text/html' }))
    return bad
  })(),
)

const folders: Record<string, string> = {}
for (const folder of ['..', '../fora', '/etc', 'a/../b', 'a\\b', 'C:/x', 'a//b', '.oculta', 'fotos/']) {
  folders[folder] = await saveUpload(new File(['x'], 'x.txt', { type: 'text/plain' }), { folder }).then(
    () => 'gravou',
    (error: Error) => (error.message.includes('pasta inválida') ? 'recusada' : error.message),
  )
}

console.log(
  JSON.stringify({
    url,
    status: served.status,
    sameBytes: Buffer.from(await served.arrayBuffer()).equals(Buffer.from(PNG)),
    nosniff: served.headers.get('x-content-type-options'),
    onDisk: readdirSync(`${process.env.STATIC_UPLOADS_DIR}/fotos`),
    refused: refused.ok ? null : refused.errors,
    folders,
    // Tipo fora da lista, ou com texto a mais: a extensão não sai do que o navegador mandou.
    unknown: await saveUpload(new File(['x'], 'x.svg', { type: 'image/svg+xml' })),
    odd: await saveUpload(new File(['x'], 'x', { type: 'image/png/../../x.php' })),
    withParameter: await saveUpload(new File(['x'], 'x.txt', { type: 'Text/Plain; charset=utf-8' })),
    atRoot: readdirSync(process.env.STATIC_UPLOADS_DIR ?? '').length,
  }),
)
process.exit(0)
