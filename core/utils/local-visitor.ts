/** Endereço desta máquina, com ou sem porta: `localhost:3000`, `127.0.0.1`, `[::1]:3000`. */
const LOCAL_HOST = /^(?:localhost|127(?:\.\d+){3}|\[::1\])(?::\d+)?$/i
const LOCAL_ADDRESS = /^(?:127(?:\.\d+){3}|::1|::ffff:127(?:\.\d+){3})$/

/**
 * Quem pede está nesta máquina? Em desenvolvimento, só essa pessoa vê código, pilha e mensagens de erro: com o HOST
 * aberto, a rede inteira alcança o servidor. Um túnel (ngrok) também chega por 127.0.0.1, mas com outro `Host`.
 */
export function isLocalVisitor(
  address: string | undefined,
  host: string | null | undefined,
  forwardedFor?: string | null,
): boolean {
  return LOCAL_ADDRESS.test(address ?? '') && LOCAL_HOST.test(host ?? '') && !forwardedFor
}
