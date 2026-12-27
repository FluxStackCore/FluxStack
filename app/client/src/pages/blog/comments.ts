// Comentários do blog de exemplo, em memória: somem ao reiniciar. Num app real, use o banco.
import { randomUUID } from 'crypto'
import { cached } from '@server/cache'

export interface Comment {
  id: string
  author: string
  text: string
}

const MAX_PER_POST = 50
const bySlug = new Map<string, Comment[]>()

/** Descarta os comentários de um post e a página que os mostra. */
export const commentsTag = (slug: string) => `comments:${slug}`

export const getComments = cached(async (slug: string) => bySlug.get(slug) ?? [], {
  key: 'blog:comments',
  tags: (slug) => [commentsTag(slug)],
})

export function saveComment(slug: string, comment: Omit<Comment, 'id'>): void {
  const comments = [...(bySlug.get(slug) ?? []), { id: randomUUID(), ...comment }]
  bySlug.set(slug, comments.slice(-MAX_PER_POST))
}
