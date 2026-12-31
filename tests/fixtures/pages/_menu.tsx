'use client'
import { useLinkStatus, useNavigating, useParams, usePathname, useSearchParams } from '@client/src/framework/address'
import { RscLink } from '@client/src/framework/RscLink'

function Spinner() {
  return useLinkStatus().pending ? <b data-testid="abrindo">abrindo</b> : null
}

/** Fica num layout, que não é montado de novo ao navegar. */
export function Menu() {
  const pathname = usePathname()
  const search = useSearchParams()
  const going = useNavigating()
  return (
    <>
      <nav aria-label="menu">
        {['/longa', '/demorada', '/demorada?de=novo', '/artigos/b'].map((href) => (
          <RscLink key={href} href={href}>
            menu {href}
            <Spinner />
          </RscLink>
        ))}
      </nav>
      <RscLink href="/artigos/b" replace scroll={false}>
        trocar por /artigos/b
      </RscLink>
      <output data-testid="onde">
        {pathname} busca={search.toString()} params={JSON.stringify(useParams())} indo={going ?? 'nada'}
      </output>
    </>
  )
}
