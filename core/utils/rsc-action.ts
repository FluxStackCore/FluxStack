/** Server Actions: o que navegador e servidor combinam. */

/** Id da ação chamada pelo JavaScript. Sem ele, o envio é um formulário comum. */
export const ACTION_HEADER = 'x-rsc-action'
/** Endereço da página que veio na resposta, quando a ação fez redirect(). */
export const LOCATION_HEADER = 'x-rsc-location'
