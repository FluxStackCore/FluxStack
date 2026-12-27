// Roda com `bun --conditions=react-server` (o vitest nÃ£o usa o React de servidor).
// Os módulos virtuais são do Vite; aqui só precisam existir.
Bun.plugin({
  name: 'vite-rsc-virtual',
  setup: (build) => {
    for (const name of ['encryption-key', 'server-references', 'assets-manifest']) {
      build.module(`virtual:vite-rsc/${name}`, () => ({ exports: { default: {} }, loader: 'object' }))
    }
  },
})
const { renderToReadableStream } = await import('@vitejs/plugin-rsc/rsc')
const { cachedComponent } = await import('@server/cache/component')
const { revalidateTag } = await import('@server/cache')

let runs = 0
let fail = false
const Item = cachedComponent(
  async ({ id }: { id: number }) => {
    runs++
    if (fail) throw new Error('banco fora')
    return (
      <p>
        item {id}, montagem {runs}
      </p>
    )
  },
  { key: 'item', tags: ['itens'] },
)

async function render(id: number): Promise<string> {
  const errors: unknown[] = []
  const stream = renderToReadableStream(<Item id={id} />, {
    onError: (e: unknown) => {
      errors.push(e)
    },
  })
  const text = await new Response(stream).text()
  return errors.length > 0 ? String(errors[0]) : `montagem ${/montagem ",(\d+)/.exec(text)?.[1]}`
}

const out = [await render(1), await render(1), await render(2)]
await revalidateTag('itens')
fail = true
out.push(await render(1))
fail = false
out.push(await render(1))
const children: unknown = <b />
out.push(
  await Item({ id: 3, children } as { id: number }).then(
    () => 'aceitou',
    (e: unknown) => String(e),
  ),
)
console.log(JSON.stringify({ out, runs }))
