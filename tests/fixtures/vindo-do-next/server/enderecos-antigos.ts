// FluxStack: app/server/enderecos-antigos.ts
import type { Plugin } from '@core/plugins/types'

export const enderecosAntigos: Plugin = {
  name: 'enderecos-antigos',
  priority: 'highest', // antes das páginas
  onBeforeRoute: (ctx) => {
    if (!ctx.path.startsWith('/antigo/')) return
    ctx.handled = true
    ctx.response = Response.redirect(new URL(ctx.path.replace('/antigo/', '/produtos/'), ctx.request.url), 308)
  },
}
