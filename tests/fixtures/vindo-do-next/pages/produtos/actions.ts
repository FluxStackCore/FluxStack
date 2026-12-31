// FluxStack: app/client/src/pages/produtos/actions.ts
'use server'
import { parseInput, t } from '@server/action'
import { currentUser } from '@server/auth/action'
import { renameProduct } from '@/tests/fixtures/vindo-do-next/server/services/produtos'

const Rename = t.Object({ id: t.String(), name: t.String({ minLength: 2, error: 'Informe o nome.' }) })

export async function rename(_state: { error?: string }, form: FormData): Promise<{ error?: string }> {
  if (!(await currentUser())) return { error: 'Entre na sua conta.' }
  const input = parseInput(Rename, form)
  if (!input.ok) return { error: input.errors.name ?? 'Dados inválidos.' }
  await renameProduct(input.data.id, input.data.name) // já chama revalidateTag
  return {}
}
