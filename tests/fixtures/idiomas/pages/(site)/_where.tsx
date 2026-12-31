'use client'
import { usePathname } from '@client/src/framework/address'

export function Where() {
  return <output>aqui: {usePathname()}</output>
}
