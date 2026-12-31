import { RscLink } from '@client/src/framework/RscLink'
import { getT, href } from '../../messages'

export const title = () => getT('inicio')('titulo')
export const nav = () => getT('menu')('inicio')

export default function Home() {
  return (
    <>
      <h1>{getT('inicio')('titulo')}</h1>
      <RscLink href={href('/produto/caneca')}>caneca</RscLink>
    </>
  )
}
