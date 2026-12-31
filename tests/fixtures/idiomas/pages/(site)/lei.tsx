import { notFound } from '@client/src/framework/control-flow'
import type { Metadata } from '@client/src/framework/routes'
import { getLang } from '../../messages'

export const metadata: Metadata = { title: 'Lei', languages: ['pt-BR'] }

export default function Law() {
  if (getLang() !== 'pt-BR') notFound()
  return <h1>Só em português</h1>
}
