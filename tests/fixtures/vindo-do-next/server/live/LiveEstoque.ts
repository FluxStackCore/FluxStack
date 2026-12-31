// FluxStack: app/server/live/LiveEstoque.ts
import { LiveComponent } from '@core/types/types'

export class LiveEstoque extends LiveComponent<typeof LiveEstoque.defaultState> {
  static componentName = 'LiveEstoque'
  static singleton = true // um estado só, visto por todos
  static publicActions = ['vender'] as const
  static updatableFields = [] as const // o navegador só muda o estado pelas actions
  static defaultState = { unidades: 10 }

  vender() {
    if (this.state.unidades > 0) this.state.unidades--
  }
}
