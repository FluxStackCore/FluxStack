// Rota DINÂMICA /blog/:slug (file-based: pages/blog/[slug].tsx).
// Server component (0 JS) — recebe os params como PROP. Funciona no server.
// notFound() responde 404 com a tela de ./_not-found.tsx.
import { notFound } from '../../framework/control-flow'
import type { PageProps, RouteParams } from '../../framework/routes'
import { RscLink } from '../../framework/RscLink'
import { POSTS } from './posts'

const findPost = ({ slug }: RouteParams) => POSTS.find((post) => post.slug === slug)

export const title = (params: RouteParams) => findPost(params)?.title ?? 'Blog'

export default function BlogPost({ params }: PageProps) {
  const post = findPost(params)
  if (!post) notFound()
  return (
    <div className="relative min-h-[calc(100vh-57px)] px-4 py-10">
      <div className="absolute inset-0 app-grid-bg opacity-70" />
      <div className="relative z-10 mx-auto max-w-3xl">
        <RscLink href="/blog" className="text-sm text-gray-400 hover:text-white">← Blog</RscLink>
        <h1 className="mt-4 text-4xl font-semibold text-white">{post.title}</h1>
        <p className="mt-4 text-gray-400">
          Rota dinâmica renderizada no <strong>server</strong> (0 JS). O slug
          <code className="text-theme"> {post.slug} </code> veio de <code className="text-theme">params</code>,
          extraído da URL pelo roteador file-based — arquivo <code className="text-theme">pages/blog/[slug].tsx</code>.
        </p>
      </div>
    </div>
  )
}
