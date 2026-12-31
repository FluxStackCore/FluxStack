/**
 * Cache de TRECHO: guarda o resultado de um server component.
 *
 *   import { cachedComponent } from '@server/cache/component'
 *
 *   const Comments = cachedComponent(
 *     async ({ slug }: { slug: string }) => <ul>{(await loadComments(slug)).map(...)}</ul>,
 *     { key: 'comments', tags: ({ slug }) => [`comments:${slug}`] },
 *   )
 *
 * Mesmas regras de `cached()`. As props entram na chave: precisam ser dados simples,
 * então `children` e funções são recusados. Client components dentro do trecho
 * funcionam (o que se guarda é o payload RSC, não HTML).
 *
 * Só para server components: fora do entry RSC este módulo não carrega; por isso não
 * sai de '@server/cache'.
 */
import type { ReactNode } from 'react'
import { createFromReadableStream, renderToReadableStream } from '@vitejs/plugin-rsc/rsc'
import { cacheEntryFor, type CachedOptions } from '@core/plugins/built-in/rsc/data'
import { pageCacheRegistry } from '@core/plugins/built-in/rsc/revalidate'

export function cachedComponent<Props extends object>(
  Component: (props: Props) => ReactNode | Promise<ReactNode>,
  options: CachedOptions<[Props]>,
): (props: Props) => Promise<ReactNode> {
  const entryFor = cacheEntryFor(Component.toString(), options)

  return async function CachedComponent(props) {
    if (entryFor.own) return Component(props)
    const payload = await pageCacheRegistry.data(entryFor([props]), async () => {
      const errors: unknown[] = []
      const stream = renderToReadableStream(<Component {...props} />, {
        onError: (error: unknown) => {
          errors.push(error)
        },
      })
      const bytes = await new Response(stream).arrayBuffer()
      // O React põe o erro dentro do stream; aqui ele volta a ser erro e nada é guardado.
      if (errors.length > 0) throw errors[0]
      return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
    })
    return createFromReadableStream<ReactNode>(new Blob([payload]).stream())
  }
}
