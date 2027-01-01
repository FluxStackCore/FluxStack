// @vitest-environment jsdom
// O payload RSC dentro do HTML: junção no servidor e leitura no navegador.
import { afterEach, describe, expect, it } from 'vitest'
import { embedPayload, readEmbeddedPayload } from '@core/client/framework/payload'

const encoder = new TextEncoder()
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/** Pedaços com o atraso (ms) antes de cada um. */
const stream = (parts: [number, string | Uint8Array][]) =>
  new ReadableStream<Uint8Array>({
    async start(controller) {
      for (const [wait, part] of parts) {
        if (wait) await sleep(wait)
        controller.enqueue(typeof part === 'string' ? encoder.encode(part) : part)
      }
      controller.close()
    },
  })

afterEach(() => {
  delete window.__rscRows
})

describe('embedPayload', () => {
  it('manda o começo antes do fim, sem cortar tags, com o fechamento por último', async () => {
    const out = embedPayload(
      stream([
        [0, '<html><body><p cla'],
        [0, 'ss="a">rápido</p>'],
        [60, '<p>lento</p>'],
        [0, '</body></html>'],
      ]),
      stream([
        [0, 'linha1\n'],
        [30, 'linha2\n'],
      ]),
    )
    const chunks: string[] = []
    for await (const chunk of out as unknown as AsyncIterable<Uint8Array>) chunks.push(new TextDecoder().decode(chunk))
    expect(chunks[0]).toContain('<p class="a">rápido</p><script>')
    expect(chunks[0]).not.toContain('lento')
    const all = chunks.join('')
    expect(all).toMatch(/lento<\/p>(<script>.*<\/script>)?<\/body><\/html>$/)
    expect(all.match(/<\/body>/g)).toHaveLength(1)
  })

  it('o navegador lê os mesmos bytes, inclusive binários e </script>', async () => {
    const rows = ['0:"</script><script>alert(1)</script> é"\n', new Uint8Array([255, 0, 200])]
    const html = await new Response(
      embedPayload(stream([[0, '<html><body></body></html>']]), stream(rows.map((r) => [0, r]))),
    ).text()
    expect(html).not.toContain('alert(1)</script>')
    for (const [, code] of html.matchAll(/<script>(.*?)<\/script>/g)) new Function('self', code)(window)
    const read = new Uint8Array(await new Response(readEmbeddedPayload()).arrayBuffer())
    expect([...read]).toEqual([...encoder.encode(rows[0] as string), 255, 0, 200])
  })

  it('visitante que sai cancela os dois lados', async () => {
    const cancelled: string[] = []
    const open = (name: string) =>
      new ReadableStream<Uint8Array>({
        cancel() {
          cancelled.push(name)
        },
      })
    await embedPayload(open('html'), open('payload'), () => cancelled.push('aviso')).cancel()
    expect(cancelled.sort()).toEqual(['aviso', 'html', 'payload'])
  })
})
