// FluxStack: app/server/jobs/relatorio.ts
import { defineJob } from '@server/background'
import { getProducts } from '@/tests/fixtures/vindo-do-next/server/services/produtos'

export const relatorio = defineJob({
  name: 'relatorio',
  every: '0 3 * * *', // todo dia às 3h
  run: async () => {
    console.log(`Produtos no catálogo: ${(await getProducts()).length}`)
  },
})
