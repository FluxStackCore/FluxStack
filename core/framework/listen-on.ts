import { isAnswering } from './port'

/**
 * Onde o servidor atende, quando quem sabe é um plugin: o app de desktop, que só fala com a própria janela, não precisa da
 * rede nem de uma porta certa. Um plugin o recebe no contexto e o chama no `setup`; sem ele, valem `PORT` e `HOST`.
 */
export interface ListenWish {
  /** `127.0.0.1`: só este computador. */
  hostname?: string
  /** No lugar de `PORT`. 0: uma livre. */
  port?: number
  /** Com a porta ocupada, usar outra livre em vez de parar. */
  orAnyPort?: boolean
}

export interface Listening {
  port: number
  /** `null`: todos os endereços da máquina. */
  hostname: string | null
  /** A porta pedida estava ocupada. */
  moved: boolean
}

/** A resposta chega quando o servidor começa a atender, depois dos ganchos: não espere por ela dentro de um. */
export type ListenOn = (wish: ListenWish) => Promise<Listening>

/**
 * Abre a porta e a fecha: outro programa pode estar nela em qualquer endereço da máquina. Antes, pergunta em cada
 * endereço do nome: de `localhost`, que são dois, o Bun abriria o que sobrou e a porta pareceria livre.
 */
export async function isPortTaken(port: number, hostname: string | undefined): Promise<boolean> {
  if (port === 0) return false
  if (hostname && (await isAnswering(port, hostname))) return true
  try {
    await Bun.serve({ port, ...(hostname && { hostname }), fetch: () => new Response() }).stop(true)
    return false
  } catch (error) {
    if ((error as { code?: string }).code === 'EADDRINUSE') return true
    throw error
  }
}
