// Partes pessoais das páginas de tests/fixtures/pages/parte (tests/e2e/rsc/personal-part.spec.ts).
import { currentUser, pageRequest } from '@server/page'
import { notFound, redirect } from '@client/src/framework/control-flow'
import { personal } from '@client/src/framework/personal'

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/** Quem está vendo, o cookie `cesta` e a busca do endereço. */
export const Who = personal('parte-quem', async ({ place }: { place: string }) => {
  const user = await currentUser()
  const { cookies, searchParams } = pageRequest()
  return (
    <b data-testid={`quem-${place}`}>
      {`${user?.toJSON().name ?? 'ninguém'}, cesta ${cookies.get('cesta') ?? '0'}, busca ${searchParams.get('q') ?? ''}`}
    </b>
  )
})

/** O que `?modo=` pedir: demora, falha, redirect() ou notFound(). */
export const Risky = personal('parte-arriscada', async () => {
  const mode = pageRequest().searchParams.get('modo')
  // Longa de propósito: num navegador sem folga de processador, a outra parte precisa aparecer antes desta chegar.
  if (mode === 'lenta') await pause(3000)
  if (mode === 'falha') throw new Error('parte quebrada')
  if (mode === 'redirect') redirect('/parte/outra')
  if (mode === 'notfound') notFound()
  return <b data-testid="arriscada">inteira</b>
})
