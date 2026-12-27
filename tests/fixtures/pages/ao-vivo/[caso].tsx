// Live Component ao lado de um server component lento, que pode falhar com o Live já na tela.
import { Suspense } from 'react'
import { LivePage } from '@client/src/framework/LivePage'
import { notFound } from '@client/src/framework/control-flow'
import { CounterDemo } from '@client/src/live/CounterDemo'
import type { PageProps } from '@client/src/framework/routes'

export const title = 'Ao vivo'

async function Slow({ caso }: { caso: string }) {
  await new Promise((resolve) => setTimeout(resolve, 600))
  if (caso === 'sumiu') notFound()
  if (caso === 'erro') throw new Error('senha-do-banco=123')
  return <p>parte lenta pronta</p>
}

export default function LiveCase({ params }: PageProps) {
  return (
    <LivePage params={params}>
      <CounterDemo />
      <Suspense fallback={<p>carregando parte</p>}>
        <Slow caso={String(params.caso)} />
      </Suspense>
    </LivePage>
  )
}
