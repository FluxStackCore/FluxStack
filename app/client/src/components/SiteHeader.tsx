// Cabeçalho do site, montado por pages/_layout.tsx. Este arquivo é seu: mude à vontade.
// Adicionar uma página em pages/ a faz aparecer aqui sozinha
// (a menos que a página exporte `nav = false`). Links via RscLink (SPA sem reload).
import FluxStackLogo from '@client/src/assets/fluxstack.svg'
import { currentPage, localPath } from '@core/utils/page-language'
import { RscLink } from '../framework/RscLink'
import { i18n, routes } from '../framework/routes'
import { UserMenu } from './UserMenu'

export function SiteHeader() {
  const lang = i18n && currentPage().lang
  const navItems = routes.filter((r) => r.inNav)

  // Tela estreita (ou com zoom): os links vão para uma segunda linha, que rola de lado, e o
  // cabeçalho sobe com a página. Fixo e com os links quebrados em várias linhas, cobria o conteúdo.
  return (
    <header className="z-50 border-b border-white/10 bg-black/60 backdrop-blur lg:sticky lg:top-0">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3 lg:flex-nowrap">
        <RscLink href={localPath('/', lang)} className="flex items-center gap-2">
          <img src={FluxStackLogo} alt="FluxStack" className="h-6 w-6" />
          <span className="font-semibold text-white">FluxStack</span>
        </RscLink>
        {/* `*:` é o estilo de cada link. Escrito uma vez só: no link, iria repetido no HTML de toda página. */}
        <nav className="order-last flex w-full items-center gap-1 overflow-x-auto *:shrink-0 *:rounded-lg *:px-3 *:py-1.5 *:text-sm *:text-gray-400 *:transition *:hover:bg-white/[0.05] *:hover:text-white *:aria-[current=page]:bg-white/10 *:aria-[current=page]:text-white lg:order-none lg:w-auto lg:flex-wrap lg:overflow-visible">
          {navItems.map((item) => (
            <RscLink key={item.path} href={localPath(item.path, lang)}>
              {typeof item.navLabel === 'function' ? item.navLabel() : item.navLabel}
            </RscLink>
          ))}
        </nav>
        <UserMenu href={localPath('/entrar', lang)} />
        {i18n && <i18n.LanguageSwitch className="text-sm text-gray-400 hover:text-white" />}
        <RscLink href="/swagger" external className="text-sm text-gray-400 hover:text-white">
          API docs
        </RscLink>
      </div>
    </header>
  )
}
