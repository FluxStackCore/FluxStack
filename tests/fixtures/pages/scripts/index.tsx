import { Script } from '@client/src/framework/Script'
import { Widget } from './_widget'

export const title = 'Scripts'

// Os arquivos /fora/*.js são respondidos pelo teste.
export default function ScriptsPage() {
  return (
    <>
      <h1>Scripts</h1>
      <script async src="/fora/comum.js" />
      <Script src="/fora/direto.js" data-conta="42" crossOrigin="anonymous" />
      <Script id="medidor">{`window.visto = [...(window.visto ?? []), 'codigo']`}</Script>
      <Script src="/fora/preguica.js" strategy="lazy" />
      <Widget />
    </>
  )
}
