// Roda no Bun (ver tests/integration/uploads/save-upload.test.ts): o formulário inteiro, do FormData ao arquivo servido.
import { readdirSync } from 'node:fs'
import { Elysia } from 'elysia'
import { parseInput, privateUpload, savePrivateUpload, saveUpload, t } from '@server/action'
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

// Anexo privado: a pasta pública não o tem, e ele sai por uma rota do app, com o tipo declarado.
const key = await savePrivateUpload(new File(['contrato'], 'c.pdf', { type: 'application/pdf' }), {
  folder: 'contratos',
})
const owner = new Elysia().get(
  '/contrato',
  async ({ query, status }) => (await privateUpload(query.key ?? '')) ?? status(404, 'não existe'),
  { query: t.Object({ key: t.Optional(t.String()) }), response: { 200: t.File(), 404: t.String() } },
)
const ask = async (wanted: string) => {
  const response = await owner.handle(new Request(`http://app.test/contrato?key=${encodeURIComponent(wanted)}`))
  return [response.status, await response.text()]
}
const { pluginsConfig } = await import('@core/config/system')
const apart = pluginsConfig.privateUploadsDir
const into = async (dir: string) => {
  Object.assign(pluginsConfig, { privateUploadsDir: dir })
  const answer = await savePrivateUpload(new File(['x'], 'x')).then(
    () => 'gravou',
    (error: Error) => error.message,
  )
  Object.assign(pluginsConfig, { privateUploadsDir: apart })
  return answer
}
const privately = {
  samePlace: await into(pluginsConfig.staticUploadsDir),
  insidePublic: await into(`${pluginsConfig.staticUploadsDir}/interno`),
  key,
  owner: await ask(key),
  outside: await ask('../../package.json'),
  missing: await ask(`contratos/${'0'.repeat(32)}.pdf`),
  publicly: (await app.handle(new Request(`http://app.test/api/uploads/${key}`))).status,
}

console.log(
  JSON.stringify({
    url,
    status: served.status,
    sameBytes: Buffer.from(await served.arrayBuffer()).equals(Buffer.from(PNG)),
    nosniff: served.headers.get('x-content-type-options'),
    onDisk: readdirSync(`${process.env.STATIC_UPLOADS_DIR}/fotos`),
    privately,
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
