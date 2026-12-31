'use server'
import { redirect } from '@client/src/framework/control-flow'
import { currentUser } from '@server/auth/action'

/** Confere quem é, como o guia manda. */
export async function wipe(): Promise<void> {
  if (!(await currentUser())) redirect('/entrar')
  console.log('EXECUTOU wipe')
}

/** Confia na regra do endereço. É o erro que o guia ensina a não cometer. */
export async function wipeUnchecked(): Promise<void> {
  console.log('EXECUTOU wipeUnchecked')
}

export async function goToPanel(): Promise<void> {
  redirect('/painel')
}
