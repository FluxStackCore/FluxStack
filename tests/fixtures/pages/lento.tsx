import { Suspense } from 'react'

export const title = 'Lento'

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

async function Slow() {
  await pause(1500)
  return <p>parte lenta pronta</p>
}

export default function SlowPage() {
  return (
    <>
      <h1>parte rápida</h1>
      <Suspense fallback={<p>carregando parte</p>}>
        <Slow />
      </Suspense>
    </>
  )
}
