/**
 * O que usar numa página montada para cada pessoa, com `export const cache = false`.
 *
 *   export const cache = false
 *   export default async function Conta() {
 *     const user = await currentUser()
 *     if (!user) redirect('/entrar')
 *     return <h1>Olá, {user.toJSON().name}</h1>
 *   }
 *
 * Guia: https://github.com/FluxStackCore/FluxStack/blob/main/LLMD/resources/page-cache.md
 */
export { pageRequest, type PageRequest } from '@core/plugins/built-in/rsc/action-context'
export { currentUser } from './auth/action'
