import { Who } from './_partes'

export const nav = false
export const cache = { tags: ['parte'] }

export default function Other() {
  return (
    <div>
      <h1 data-testid="titulo">Outra</h1>
      <Who place="outra" fallback={<i data-testid="espera-outra">carregando</i>} />
    </div>
  )
}
