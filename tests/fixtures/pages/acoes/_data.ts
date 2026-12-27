// Só no servidor: o teste do build confere que este texto não chega ao navegador.
import { cached } from '@server/cache'

export const SERVER_ONLY = 'SOMENTE-NO-SERVIDOR-4471'
/** Capturado por uma ação dentro da página: vai no HTML, cifrado. */
export const CAPTURED = 'VALOR-CAPTURADO-9137'

const items: string[] = []
export const addItem = (item: string) => {
  items.push(item)
}
export const getItems = cached(async () => [...items], { key: 'acoes-itens', tags: ['acoes-itens'] })
