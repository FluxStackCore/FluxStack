// Rota DINÂMICA /blog/:slug (file-based: pages/blog/[slug].tsx).
// Server component — recebe os params como PROP; só o formulário de comentário tem JS.
// Os posts conhecidos saem prontos do build; notFound() responde 404 com a tela de ./_not-found.tsx.
import { notFound } from '../../framework/control-flow'
import type { Metadata, PageProps, RouteParams } from '../../framework/routes'
import { RscLink } from '../../framework/RscLink'
import { CommentForm } from './CommentForm'
import { getComments } from './comments'
import { getPosts } from './posts'

type Params = RouteParams<'blog/[slug]'>

const findPost = async ({ slug }: Params) => (await getPosts()).find((post) => post.slug === slug)

export const metadata = async (params: Params): Promise<Metadata> => ({
  title: (await findPost(params))?.title ?? 'Blog',
  canonical: `/blog/${params.slug}`,
  openGraph: { type: 'article' },
})
// A cópia serve a todos, com ou sem login. Os comentários entram sozinhos: `getComments` é um `cached()` com a
// própria tag, e `addComment` a descarta, então quem comentou já recebe a página nova.
export const cache = { tags: ['posts'] }
export const staticParams = async () => (await getPosts()).map(({ slug }) => ({ slug }))

export default async function BlogPost({ params }: PageProps<'blog/[slug]'>) {
  const post = await findPost(params)
  if (!post) notFound()
  const comments = await getComments(post.slug)
  return (
    <div className="relative min-h-[calc(100vh-57px)] px-4 py-10">
      <div className="absolute inset-0 app-grid-bg opacity-70" />
      <div className="relative z-10 mx-auto max-w-3xl">
        <RscLink href="/blog" className="text-sm text-gray-400 hover:text-white">
          ← Blog
        </RscLink>
        <h1 className="mt-4 text-4xl font-semibold text-white">{post.title}</h1>
        <p className="mt-4 text-gray-400">
          Rota dinâmica renderizada no <strong>server</strong>. O slug
          <code className="text-theme"> {post.slug} </code> veio de <code className="text-theme">params</code>, extraído
          da URL pelo roteador file-based — arquivo <code className="text-theme">pages/blog/[slug].tsx</code>.
        </p>

        <section className="mt-10 border-t border-white/10 pt-6" aria-label="Comentários">
          <h2 className="text-xl font-semibold text-white">Comentários</h2>
          <ul className="mt-4 space-y-3">
            {comments.map(({ id, author, text }) => (
              <li key={id} className="text-gray-300">
                <strong className="text-white">{author}</strong>: {text}
              </li>
            ))}
          </ul>
          <CommentForm slug={post.slug} />
        </section>
      </div>
    </div>
  )
}
