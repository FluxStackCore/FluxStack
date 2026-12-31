import type { PagePart } from './scope'

/**
 * Um render, vários destinos: os visitantes recebem os pedaços conforme saem e o
 * cache recebe a página inteira no fim.
 *
 * O render é lido até o fim por conta própria. Um visitante lento ou que
 * desconecta não atrasa nem interrompe os outros.
 */
export class PageBroadcast {
  private readonly chunks: Uint8Array[] = []
  private readonly listeners = new Set<ReadableStreamDefaultController<Uint8Array>>()
  private finished = false
  /** A página completa; rejeita se o stream cair no meio. */
  readonly done: Promise<Uint8Array<ArrayBuffer>>

  constructor(
    body: ReadableStream<Uint8Array>,
    readonly contentType: string,
    /** As declaradas pela página mais as dos dados que ela leu até agora. */
    readonly tags: () => string[],
    /** Partes pessoais que o render encontrou até agora; completas em `done`. */
    readonly parts: () => PagePart[] = () => [],
  ) {
    this.done = this.drain(body)
    // Quem precisa do resultado usa `done`; sem ninguém, a falha não derruba o processo.
    this.done.catch(() => {})
  }

  private async drain(body: ReadableStream<Uint8Array>): Promise<Uint8Array<ArrayBuffer>> {
    const reader = body.getReader()
    try {
      for (let next = await reader.read(); !next.done; next = await reader.read()) {
        this.chunks.push(next.value)
        for (const listener of this.listeners) listener.enqueue(next.value)
      }
    } catch (error) {
      // A conexão cai em vez de terminar: o navegador sabe que veio incompleta.
      for (const listener of this.listeners) listener.error(error)
      throw error
    }
    this.finished = true
    for (const listener of this.listeners) listener.close()
    this.listeners.clear()
    return Buffer.concat(this.chunks)
  }

  /** O que já saiu e o que ainda vier. */
  stream(): ReadableStream<Uint8Array> {
    let own: ReadableStreamDefaultController<Uint8Array>
    return new ReadableStream<Uint8Array>({
      start: (controller) => {
        own = controller
        for (const chunk of this.chunks) controller.enqueue(chunk)
        if (this.finished) controller.close()
        else this.listeners.add(controller)
      },
      cancel: () => {
        this.listeners.delete(own)
      },
    })
  }
}

/** Renders em envio, por chave de página. */
export class BroadcastBoard {
  private readonly live = new Map<string, PageBroadcast>()
  private readonly waiting = new Map<string, Set<(broadcast: PageBroadcast) => void>>()

  /** Avisa quem espera a página; sai do quadro quando o render termina. */
  publish(key: string, broadcast: PageBroadcast): void {
    this.live.set(key, broadcast)
    const remove = () => {
      if (this.live.get(key) === broadcast) this.live.delete(key)
    }
    broadcast.done.then(remove, remove)
    const waiting = this.waiting.get(key)
    this.waiting.delete(key)
    waiting?.forEach((notify) => notify(broadcast))
  }

  /** O próximo render de `key` que `accepts` aceitar, ou o resultado de `otherwise` se vier antes. */
  async next<T>(
    key: string,
    accepts: (broadcast: PageBroadcast) => boolean,
    otherwise: Promise<T>,
  ): Promise<PageBroadcast | T> {
    let stop = () => {}
    const found = new Promise<PageBroadcast>((resolve) => {
      const check = (broadcast: PageBroadcast) => {
        if (accepts(broadcast)) return resolve(broadcast)
        const set = this.waiting.get(key) ?? new Set()
        this.waiting.set(key, set.add(check))
      }
      stop = () => {
        const set = this.waiting.get(key)
        if (set?.delete(check) && set.size === 0) this.waiting.delete(key)
      }
      const current = this.live.get(key)
      if (current && accepts(current)) resolve(current)
      else this.waiting.set(key, (this.waiting.get(key) ?? new Set()).add(check))
    })
    return Promise.race([found, otherwise]).finally(stop)
  }
}
