// Dados do blog de exemplo. Num app real, `getPosts` leria do banco; depois de alterar
// um post, `await revalidateTag('posts')` descarta estes dados e as páginas que os usam.
import { cached } from '@server/cache'

const POSTS = [
  { slug: 'hello-world', title: 'Hello, world' },
  { slug: 'server-components', title: 'Server Components no FluxStack' },
  { slug: 'live-components', title: 'Live Components em tempo real' },
]

export const getPosts = cached(async () => POSTS, { key: 'blog:posts', tags: ['posts'] })
