'use server'
import { redirect } from '@client/src/framework/control-flow'
import { getT, href } from '../../../messages'

export async function send(_previous: string, form: FormData): Promise<string> {
  const nome = String(form.get('nome'))
  if (nome === 'sair') redirect(href('/sobre'))
  return getT('contato')('obrigado', { nome })
}
