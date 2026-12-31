// Igual para todos e guardada, com partes de cada pessoa (tests/integration/rsc/personal-leak.test.ts).
// A página tenta enxergar quem pediu por todos os caminhos e engole os erros: não pode conseguir nada.
// As partes enxergam, e fazem de tudo: demoram, falham, saem por redirect() e notFound(), leem dado
// guardado e invalidam a própria página enquanto ela é servida. O cookie `modo` escolhe o quê.
import { cached, revalidateTag } from '@server/cache'
import { cachedComponent } from '@server/cache/component'
import { currentUser, pageRequest } from '@server/page'
import { notFound, redirect } from '@client/src/framework/control-flow'
import { personal } from '@client/src/framework/personal'

export const nav = false
export const cache = { tags: ['partes'], revalidate: 1 }

let renders = 0
const count = () => ++renders
/** Espera `ms` mais um tanto sorteado, até `extra`. */
const pause = (ms: number, extra = 0) => new Promise((resolve) => setTimeout(resolve, ms + Math.random() * extra))

const attempt = async (read: () => unknown) => {
  try {
    return String(await read())
  } catch {
    return 'nada'
  }
}
const whoAsked = () => {
  const { cookies, headers, searchParams } = pageRequest()
  return [cookies.get('nome'), headers.get('authorization'), headers.get('cookie'), searchParams.get('de')].join(' ')
}
// Chamados de dentro de uma parte: o que eles guardam é de todos, e não pode enxergar quem pediu.
const viaData = cached(() => attempt(whoAsked), { key: 'partes:dado', revalidate: 1 })
const ViaPiece = cachedComponent(async () => <i>{await attempt(whoAsked)}</i>, { key: 'partes:trecho', revalidate: 1 })

const Who = personal('vazamento-quem', async ({ label }: { label: string }) => {
  const { cookies } = pageRequest()
  const mode = cookies.get('modo')
  if (mode === 'lenta') await pause(150, 150)
  else await pause(0, 30)
  if (mode === 'invalida') await revalidateTag('partes')
  const user = await currentUser()
  return (
    <b data-testid="quem">
      {label} {whoAsked()} {`conta=${user?.toJSON().name ?? 'ninguém'}`} dado={await viaData()} <ViaPiece />
    </b>
  )
})

const Risky = personal('vazamento-arriscada', async () => {
  const { cookies } = pageRequest()
  const mode = cookies.get('modo')
  await pause(0, 30)
  if (mode === 'falha') throw new Error(`parte quebrada de ${cookies.get('nome')}`)
  if (mode === 'redirect') redirect(`/?de=${cookies.get('nome')}`)
  if (mode === 'notfound') notFound()
  return <b data-testid="arriscada">inteira {cookies.get('nome')}</b>
})

export default async function WithParts() {
  await pause(20, 40)
  return (
    <main>
      <p data-testid="compartilhada">
        render-{count()} {await attempt(whoAsked)} {await attempt(async () => (await currentUser())?.toJSON().name)}
      </p>
      <Who
        label="primeira"
        fallback={
          <a href="/entrar" data-testid="espera">
            Entrar
          </a>
        }
      />
      <Risky fallback={<i data-testid="espera-arriscada">...</i>} />
    </main>
  )
}
