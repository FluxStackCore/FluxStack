// Tela 404 de /blog: vale para notFound() nas páginas desta pasta e para
// endereços abaixo de /blog que não existem.
import { RscLink } from '../../framework/RscLink'

export default function PostNotFound() {
  return (
    <div className="mx-auto min-h-[calc(100vh-57px)] max-w-3xl px-4 py-10">
      <h1 className="text-4xl font-semibold text-white">Post não encontrado</h1>
      <p className="mt-4 text-gray-400">Ele pode ter sido removido ou o endereço está errado.</p>
      <RscLink href="/blog" className="mt-6 inline-block text-sm text-theme">
        Ver todos os posts
      </RscLink>
    </div>
  )
}
