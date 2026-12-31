'use server'
import { actionRequest } from '@server/action'

/** Grava um cookie: a parte pessoal da página tem de mostrar o valor novo. */
export async function addToBasket() {
  const { cookies } = actionRequest()
  cookies.set('cesta', String(Number(cookies.get('cesta') ?? '0') + 1))
}
