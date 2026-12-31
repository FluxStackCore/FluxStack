// Como uma biblioteca de gráficos importada no servidor: chama `createContext` ao ser lida, e ali ele não existe.
import * as React from 'react'

const name: string = 'createContext'
const context: unknown = (React as unknown as Record<string, (value: null) => unknown>)[name]?.call(React, null)
if (context === undefined) throw new TypeError(`React.${name} is not a function`)

export default function Grafico() {
  return <h1>gráfico</h1>
}
