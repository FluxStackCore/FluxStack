// Área fechada por uma regra de tests/fixtures/proxy-server.ts, com cópia guardada: é igual para todos que entram.
import { goToPanel, wipe, wipeUnchecked } from './_actions'

export const cache = { tags: ['painel'] }

export default function Painel() {
  return (
    <>
      <h1>conteúdo do painel</h1>
      <form action={wipe} data-acao="confere" />
      <form action={wipeUnchecked} data-acao="nao-confere" />
      <form action={goToPanel} data-acao="leva-ao-painel" />
    </>
  )
}
