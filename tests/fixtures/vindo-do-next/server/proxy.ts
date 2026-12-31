// FluxStack: app/server/proxy.ts
import { defineProxy } from '@core/server/proxy'

export const proxy = defineProxy(({ path, redirect, next }) => {
  if (path.startsWith('/antigo/')) return redirect(path.replace('/antigo/', '/produtos/'), 308)
  return next()
})
