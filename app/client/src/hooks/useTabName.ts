'use client'
// Nome sorteado para esta aba. Só existe no navegador: no HTML do servidor (que
// fica em cache e é igual para todos) e na hidratação sai vazio; logo depois
// aparece o nome, guardado na aba para sobreviver ao F5.
import { useSyncExternalStore } from 'react'

const names = new Map<string, string>()
const neverChanges = () => () => {}

function tabName(key: string, create: () => string): string {
  const known = names.get(key)
  if (known) return known
  let name: string | null = null
  try {
    name = sessionStorage.getItem(key)
  } catch {
    /* armazenamento bloqueado: vale só na memória */
  }
  name ||= create()
  names.set(key, name)
  try {
    sessionStorage.setItem(key, name)
  } catch {
    /* idem */
  }
  return name
}

export function useTabName(key: string, create: () => string): string {
  return useSyncExternalStore(
    neverChanges,
    () => tabName(key, create),
    () => '',
  )
}
