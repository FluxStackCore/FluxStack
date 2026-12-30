import { LivePage } from '@client/src/framework/LivePage'
import { PlainForm } from './_forms'

export const title = 'Formulário com Live'

export default function LiveForm() {
  return (
    <LivePage>
      <PlainForm />
    </LivePage>
  )
}
