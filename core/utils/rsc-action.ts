/** Páginas e Server Actions: o que navegador e servidor combinam. */

/** Resposta de uma navegação `.rsc` que deve ir para outro endereço: o fetch seguiria um 307 sozinho e receberia HTML. */
export const REDIRECT_HEADER = 'x-rsc-redirect'
/** Arquivo de entrada do JavaScript deste build, em toda resposta `.rsc` de produção (ver framework/version.ts). */
export const BUILD_HEADER = 'x-rsc-build'

/** Ninguém está esperando (build, remontagem do cache): só responder com a página inteira pronta. */
export const WHOLE_HEADER = 'x-rsc-whole'

/** Pedido antes de qualquer clique: a página só se já houver cópia guardada; senão 204, sem montar nada. */
export const NEARBY_HEADER = 'x-rsc-nearby'

/**
 * Só as partes pessoais de uma página (ver framework/personal.tsx), sem ela. Têm endereço próprio, `/loja.parts.rsc`,
 * para um CDN nunca confundir com a página, e exigem o header, que um `<script src>` de outro site não manda.
 */
export const PARTS_SUFFIX = '.parts.rsc'
export const PARTS_HEADER = 'x-rsc-parts'

/**
 * `/loja.parts.rsc` com o header → `/loja.rsc`, a página de que as partes são. null em qualquer outro pedido. O roteador
 * e o `proxy` (core/server/proxy.ts) usam esta mesma função: a regra da página vale para as partes dela.
 */
export const pageOfParts = (path: string, headers: Headers): string | null =>
  path.endsWith(PARTS_SUFFIX) && headers.has(PARTS_HEADER) ? `${path.slice(0, -PARTS_SUFFIX.length)}.rsc` : null

/** Id da ação chamada pelo JavaScript. Sem ele, o envio é um formulário comum. */
export const ACTION_HEADER = 'x-rsc-action'
/** Endereço da página que veio na resposta, quando a ação fez redirect(). */
export const LOCATION_HEADER = 'x-rsc-location'

/** Idioma que a pessoa escolheu no site (ver core/utils/page-language.ts). */
export const LANGUAGE_COOKIE = 'fluxstack_lang'

/** O IP de quem pediu a página, do rscPlugin para o entry RSC. O que vier do navegador é sempre sobrescrito. */
export const VISITOR_IP_HEADER = 'x-fluxstack-visitor-ip'
