'use client'
// Contexto + hook de params da rota (sem componentes — arquivo separado para o
// Fast Refresh do params.tsx). Ver params.tsx para a regra de uso.
import { createContext, useContext } from 'react'
import type { RouteParams } from './routes'

export const ParamsContext = createContext<RouteParams>({})

export function useParams<T extends RouteParams = RouteParams>(): T {
  return useContext(ParamsContext) as T
}
