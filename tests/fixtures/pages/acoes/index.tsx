import { revalidateTag } from '@server/cache'
import { explode, goAway } from './_actions'
import { addItem, CAPTURED, getItems } from './_data'
import { AddForm, Calls, PlainForm } from './_forms'

export const title = 'Ações'

export default async function Acoes() {
  const items = await getItems()
  const secret = CAPTURED

  async function addCaptured() {
    'use server'
    addItem(`capturado ${secret === CAPTURED}`)
    await revalidateTag('acoes-itens')
  }

  return (
    <>
      <h1>Ações</h1>
      <p data-testid="no-servidor">{items.join(',')}</p>
      <AddForm items={items} />
      <PlainForm />
      <Calls />
      <form action={addCaptured}>
        <button>capturada</button>
      </form>
      <form action={goAway}>
        <input name="to" aria-label="destino" defaultValue="/acoes/destino?de=acao" />
        <button>redirecionar</button>
      </form>
      <form action={explode}>
        <button>quebrar formulário</button>
      </form>
    </>
  )
}
