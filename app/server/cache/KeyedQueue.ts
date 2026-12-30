/**
 * Uma tarefa por vez em cada chave: "ler, mudar e gravar" sem que outra se meta no meio.
 * Vale neste processo; várias instâncias sobre o mesmo Redis não esperam umas pelas outras.
 */
export class KeyedQueue {
  /** Última tarefa de cada chave; some quando termina. */
  private last = new Map<string, Promise<unknown>>()

  run<T>(key: string, task: () => Promise<T>): Promise<T> {
    const result = (this.last.get(key) ?? Promise.resolve()).then(task)
    const settled = result
      .catch(() => {})
      .then(() => {
        if (this.last.get(key) === settled) this.last.delete(key)
      })
    this.last.set(key, settled)
    return result
  }
}
