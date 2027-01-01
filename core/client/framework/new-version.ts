// Entrou outra versão no ar com esta aba aberta? Usado pela conexão Live e pela tela de erro dela, que não passam pelas
// respostas `.rsc` (ver ./version.ts). Vale também no modo SPA.
import { showNotice } from './notice'

export const UPDATED = 'O site foi atualizado. Recarregue para ver a página nova.'

/** O arquivo de entrada desta aba. Quem diz é ./version.ts, que fica dentro dele; em dev, ninguém diz. */
let script: string | null = null
export const thisTabRuns = (path: string | null): void => {
  script = path
}

/**
 * Pergunta ao servidor se o JavaScript desta aba ainda está lá: o nome do arquivo muda junto com qualquer código do
 * navegador. Sem resposta, não dá para saber: `false`.
 */
export async function siteUpdated(): Promise<boolean> {
  if (!script) return false
  // O endereço único passa por um CDN que ainda guarde o arquivo antigo.
  return fetch(`${script}?agora=${Date.now()}`, { method: 'HEAD', cache: 'no-store' }).then(
    ({ status }) => status === 404,
    () => false,
  )
}

/** Oferece recarregar, se outra versão entrou no ar. A pessoa escolhe a hora: o que ela digitou continua na tela. */
export async function offerNewVersion(): Promise<void> {
  if ((await siteUpdated()) && (await showNotice(UPDATED, 'Recarregar'))) window.location.reload()
}
