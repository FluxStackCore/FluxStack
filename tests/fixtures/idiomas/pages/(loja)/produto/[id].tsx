import { notFound } from '@client/src/framework/control-flow'
import type { PageProps } from '@client/src/framework/routes'
import { getLang, getT } from '../../../messages'
import { ContactForm } from './ContactForm'
import { send } from './actions'

const NAMES: Record<string, string[]> = { 'pt-BR': ['caneca', 'camisa'], en: ['caneca'] }

export const staticParams = () => (NAMES[getLang()] ?? []).map((id) => ({ id }))

export default function Product({ params }: PageProps<'(loja)/produto/[id]'>) {
  if (!NAMES[getLang()]?.includes(params.id)) notFound()
  return (
    <>
      <h1>{params.id}</h1>
      <ContactForm texts={getT('contato').texts} send={send} />
    </>
  )
}
