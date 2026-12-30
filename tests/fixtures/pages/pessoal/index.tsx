// Página montada para cada pessoa.
import { Suspense } from 'react'
import { redirect } from '@client/src/framework/control-flow'
import { currentUser, pageRequest } from '@server/page'
import { leave } from './_actions'

export const cache = false
export const title = async () => `Conta de ${await name()}`

const name = async () => (await currentUser())?.toJSON().name ?? 'ninguém'

/** Chega depois do início do envio: ainda precisa ser de quem pediu. */
async function Late() {
  await new Promise((resolve) => setTimeout(resolve, 60 + Math.random() * 60))
  return <p data-testid="devagar">{await name()}</p>
}

export default async function Personal() {
  const { cookies, searchParams } = pageRequest()
  if (searchParams.has('exige') && !(await currentUser())) redirect('/')
  return (
    <>
      <p data-testid="nome">{await name()}</p>
      <p data-testid="tema">{cookies.get('tema') ?? 'sem tema'}</p>
      <p data-testid="busca">{searchParams.get('q') ?? 'sem busca'}</p>
      <Suspense fallback="carregando">
        <Late />
      </Suspense>
      <form action={leave}>
        <button>Sair</button>
      </form>
    </>
  )
}
