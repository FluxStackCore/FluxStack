// Igual para todos, por escrito. Tenta enxergar quem pediu por todos os caminhos e engole os erros:
// nada do que ela consegue pode ser de alguém (tests/integration/rsc/page-leak.test.ts).
import { cached } from '@server/cache'
import { cachedComponent } from '@server/cache/component'
import { currentUser, pageRequest } from '@server/page'

export const nav = false
export const cache = { tags: ['vazamento'], revalidate: 1 }

let renders = 0
const count = () => ++renders
const pause = () => new Promise((resolve) => setTimeout(resolve, 20 + Math.random() * 40))

const attempt = async (read: () => unknown) => {
  try {
    return String(await read())
  } catch {
    return 'nada'
  }
}
const whoAsked = () => {
  const { cookies, headers, searchParams, url } = pageRequest()
  return [cookies.get('nome'), headers.get('authorization'), headers.get('cookie'), searchParams.get('de'), url.href]
}
const viaData = cached(() => attempt(whoAsked), { key: 'vazamento:dado', revalidate: 1 })
const ViaPart = cachedComponent(async () => <i>{await attempt(whoAsked)}</i>, {
  key: 'vazamento:trecho',
  revalidate: 1,
})

export default async function Shared() {
  await pause()
  return (
    <p data-testid="compartilhada">
      render-{count()} {await attempt(whoAsked)} {await attempt(async () => (await currentUser())?.toJSON().name)}{' '}
      {await viaData()} <ViaPart />
    </p>
  )
}
