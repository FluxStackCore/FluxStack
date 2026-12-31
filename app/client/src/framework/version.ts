// Depois de um deploy, a aba aberta continua com o JavaScript do build anterior, e uma página
// nova montada com ele quebra ou mostra o componente antigo. O servidor diz em cada resposta
// `.rsc` qual é o JavaScript dele; se não for o desta aba, a página é aberta por inteiro.
import { BUILD_HEADER } from '@core/utils/rsc-action'
import { siteUpdated, thisTabRuns } from './new-version'

/**
 * Arquivo de entrada desta aba. O nome traz um código que muda junto com qualquer código do navegador.
 * Só o arquivo de entrada pode importar este módulo: em outro pedaço do JavaScript, o endereço seria o dele.
 */
const running = import.meta.env.DEV ? null : new URL(import.meta.url).pathname
const STORAGE_KEY = 'fluxstack:reloaded'

export function isOutdated(response: Response): boolean {
  const served = response.headers.get(BUILD_HEADER)
  return running !== null && served !== null && served !== running
}

/**
 * Vale abrir `rscUrl` por inteiro? Uma vez para cada troca de versão: se o JavaScript velho voltou (CDN com
 * a página antiga, servidores com builds diferentes), insistir seria recarregar sem parar.
 */
export function mayReload(rscUrl: string, response: Response): boolean {
  return isFirst([rscUrl, running, response.headers.get(BUILD_HEADER)].join(' '))
}

function isFirst(attempt: string): boolean {
  try {
    const made = JSON.parse(window.sessionStorage.getItem(STORAGE_KEY) ?? '[]') as string[]
    if (made.includes(attempt)) return false
    window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify([...made, attempt].slice(-50)))
    return true
  } catch {
    return false // sem onde anotar, não arrisca o laço
  }
}

/**
 * Um `import()` (tela carregada só quando precisa) pediu um arquivo que não existe mais: a aba é de antes de um deploy.
 * Abre a página de novo, uma vez. Sem rede o `import()` também falha, e aí recarregar tiraria a página da tela: por
 * isso pergunta antes ao servidor se o JavaScript desta aba ainda está lá.
 */
export function reloadWhenOutdated(): void {
  thisTabRuns(running)
  window.addEventListener('vite:preloadError', () => {
    void siteUpdated().then((updated) => {
      if (updated && isFirst(`${running} sumiu`)) window.location.reload()
    })
  })
}
