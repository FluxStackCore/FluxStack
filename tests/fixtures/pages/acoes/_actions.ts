'use server'
import { actionRequest, parseInput, t } from '@server/action'
import { currentUser } from '@server/auth/action'
import { revalidateTag } from '@server/cache'
import { notFound, redirect } from '@client/src/framework/control-flow'
import { addItem, SERVER_ONLY } from './_data'

const Item = t.Object({
  item: t.String({ minLength: 2, error: 'Pelo menos 2 letras' }),
  wait: t.Optional(t.Number({ maximum: 5000 })),
})

export interface AddState {
  added: number
  error?: string
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

export async function add(state: AddState, form: FormData): Promise<AddState> {
  const input = parseInput(Item, form)
  if (!input.ok) return { ...state, error: input.errors.item ?? 'Inválido' }
  await sleep(input.data.wait ?? 0)
  addItem(input.data.item)
  await revalidateTag('acoes-itens')
  return { added: state.added + 1 }
}

export async function goAway(form: FormData): Promise<void> {
  actionRequest().cookies.set('foi', 'sim')
  redirect(String(form.get('to') ?? '/acoes/destino?de=acao'))
}

export async function vanish(): Promise<void> {
  notFound()
}

export async function explode(): Promise<void> {
  throw new Error(`falha interna ${SERVER_ONLY}`)
}

export async function echo(value: unknown): Promise<unknown> {
  return value
}

export async function unserializable(): Promise<unknown> {
  return () => 'função não atravessa'
}

export async function whoAmI(): Promise<string> {
  const { cookies, ip, url } = actionRequest()
  return JSON.stringify({
    visto: cookies.get('visto') ?? null,
    ip: ip !== '',
    path: url.pathname,
    user: (await currentUser())?.toJSON().email ?? null,
  })
}
