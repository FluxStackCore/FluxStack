'use server'
// Uma Server Action é um endpoint público: qualquer pessoa pode chamá-la com qualquer
// valor. Por isso login e validação ficam aqui dentro, e não só na tela.
import { parseInput, t } from '@server/action'
import { getRateLimiter } from '@server/auth'
import { currentUser } from '@server/auth/action'
import { revalidateTag } from '@server/cache'
import { commentsTag, saveComment } from './comments'
import { getPosts } from './posts'

export interface CommentState {
  error?: string
  /** O texto recusado, para a pessoa corrigir. */
  text?: string
  needsLogin?: boolean
}

const PER_MINUTE = 5

const NewComment = t.Object({
  slug: t.String(),
  text: t.String({ pattern: '\\S', maxLength: 500, error: 'Escreva um comentário de até 500 letras.' }),
})

export async function addComment(_state: CommentState, form: FormData): Promise<CommentState> {
  const input = parseInput(NewComment, form)
  if (!input.ok) return { error: input.errors.text ?? 'Comentário inválido.' }
  const { slug, text } = input.data

  const user = await currentUser()
  if (!user) return { error: 'Entre na sua conta para comentar.', needsLogin: true, text }
  if (!(await getPosts()).some((post) => post.slug === slug)) return { error: 'Este post não existe mais.' }
  if ((await getRateLimiter().hit(`comment:${user.getAuthId()}`, 60)) > PER_MINUTE) {
    return { error: 'Muitos comentários seguidos. Espere um minuto.', text }
  }

  saveComment(slug, { author: user.toJSON().name ?? 'Sem nome', text: text.trim() })
  await revalidateTag(commentsTag(slug))
  return {}
}
