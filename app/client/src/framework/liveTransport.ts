// Transporte dos Live Components no cliente — valor ÚNICO para todos os
// Providers (App, LivePage, keep-alive do entry.browser). Eles compartilham a
// conexão pelo pool, cuja chave inclui o transporte: valores diferentes abririam
// duas conexões.
//
// PADRÃO: SSE. Passa em praticamente qualquer infraestrutura (proxies, CDNs,
// HTTP/2) e cobre a maioria dos apps. Se o SSE não conectar, desce para HTTP puro.
//
//   VITE_LIVE_TRANSPORT=sse        (padrão) SSE → HTTP
//   VITE_LIVE_TRANSPORT=websocket  tempo real de baixíssima latência (jogos, cursor
//                                  ao vivo, muitas actions/s) → cai para SSE → HTTP
//   VITE_LIVE_TRANSPORT=http       só HTTP puro (long-polling + POST)
//   VITE_LIVE_TRANSPORT=auto       mesmo que websocket (WebSocket → SSE → HTTP)
//
// Por que WebSocket é mais rápido: no SSE o servidor empurra em stream contínuo,
// mas cada action do cliente vira um POST. No WebSocket as duas direções usam a
// mesma conexão aberta.
//
// O servidor precisa de LIVE_SSE_ENABLED / LIVE_HTTP_ENABLED (ambos padrão true).
// Ver https://github.com/FluxStackCore/fluxstack-live/blob/main/specs/07-transports.md

export type LiveTransportMode = 'websocket' | 'sse' | 'http'

/** Cadeia de fallback efetiva (o LiveConnection desce se o atual nunca abrir). */
const CHAINS: Record<string, readonly LiveTransportMode[]> = {
  sse: ['sse', 'http'],
  websocket: ['websocket', 'sse', 'http'],
  auto: ['websocket', 'sse', 'http'],
  http: ['http'],
}

function readChain(): readonly LiveTransportMode[] {
  const raw = (import.meta as { env?: Record<string, string | undefined> }).env?.VITE_LIVE_TRANSPORT
  return CHAINS[raw ?? ''] ?? CHAINS.sse!
}

export const LIVE_TRANSPORT: readonly LiveTransportMode[] = readChain()
