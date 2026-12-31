// Quem pediu, lido uma vez por render com o `cache()` do React, como em qualquer app com server components.
import { cache } from 'react'
import { cached } from '@server/cache'
import { cachedComponent } from '@server/cache/component'
import { pageRequest } from '@server/page'

export const me = cache(async () => pageRequest().cookies.get('nome') ?? 'ninguém')
const whoOrNobody = () => me().catch(() => 'ninguém')

// Guardados para todos. Chamados depois de `me()` no render de uma pessoa, não podem ler o que ele memorizou.
export const suggestions = cached(async () => `sugestões de ${await whoOrNobody()}`, {
  key: 'vazamento:sugestões',
  revalidate: 1,
})
export const Piece = cachedComponent(async () => `trecho de ${await whoOrNobody()}`, {
  key: 'vazamento:trecho-memo',
  revalidate: 1,
})
