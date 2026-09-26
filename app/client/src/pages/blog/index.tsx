// Rota /blog (file-based: pages/blog/index.tsx) — índice dos posts de exemplo.
// Server component (0 JS). Os posts reais viriam de um banco/CMS; aqui são slugs
// fixos só para demonstrar a rota dinâmica pages/blog/[slug].tsx.

export const title = 'Blog'

const POSTS = [
  { slug: 'hello-world', title: 'Hello, world' },
  { slug: 'server-components', title: 'Server Components no FluxStack' },
  { slug: 'live-components', title: 'Live Components em tempo real' },
]

export default function BlogIndex() {
  return (
    <div className="relative min-h-[calc(100vh-57px)] px-4 py-10">
      <div className="absolute inset-0 app-grid-bg opacity-70" />
      <div className="relative z-10 mx-auto max-w-3xl">
        <h1 className="text-4xl font-semibold text-white">Blog</h1>
        <p className="mt-2 text-gray-400">
          Posts de exemplo — cada link abre a rota dinâmica <code className="text-theme">/blog/:slug</code>.
        </p>
        <ul className="mt-6 space-y-3">
          {POSTS.map((post) => (
            <li key={post.slug}>
              <a
                href={`/blog/${post.slug}`}
                className="block rounded-lg border border-white/10 bg-white/5 px-4 py-3 text-white hover:bg-white/10"
              >
                {post.title}
                <span className="ml-2 text-sm text-gray-500">/blog/{post.slug}</span>
              </a>
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}
