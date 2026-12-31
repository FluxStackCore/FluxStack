import type { Metadata } from '@client/src/framework/routes'
import { getLang, getT } from '../../messages'

export const metadata = (): Metadata => ({ title: getT('sobre')('titulo'), openGraph: { url: '/sobre' } })
export const nav = () => getT('menu')('sobre')

export default async function About() {
  await new Promise((resolve) => setTimeout(resolve, 5)) // o idioma continua valendo depois de um await
  const t = getT('sobre')
  const day = new Intl.DateTimeFormat(getLang(), { dateStyle: 'long', timeZone: 'UTC' }).format(new Date('2026-03-01'))
  return (
    <>
      <h1>{t('titulo')}</h1>
      <p>{t('visitas', { count: 1234 })}</p>
      <time>{day}</time>
    </>
  )
}
