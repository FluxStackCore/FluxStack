import { getItems } from './_data'

export const title = 'Destino'

export default async function Destino() {
  return (
    <>
      <h1>Destino</h1>
      <p data-testid="no-servidor">{(await getItems()).join(',')}</p>
    </>
  )
}
