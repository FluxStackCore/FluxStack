'use client'
// Script de terceiros: analytics, chat, mapa. Um <script> escrito na página só roda na primeira visita; este roda
// também quando se chega por um link, uma vez só por `src` (ou `id`), e avisa quando carregou.
import { useEffect, useEffectEvent, type ComponentProps } from 'react'

type TagProps = Omit<ComponentProps<'script'>, 'ref' | 'children' | 'dangerouslySetInnerHTML' | 'onLoad' | 'onError'>

interface Options {
  /** `lazy`: só quando o navegador estiver parado, para o que ninguém espera (chat, pesquisa). */
  strategy?: 'afterInteractive' | 'lazy'
  /** Uma vez, quando o script carrega. */
  onLoad?: () => void
  /** Cada vez que esta tela aparece, com o script já carregado: para iniciar o widget dela. */
  onReady?: () => void
  /** Não carregou (rede, bloqueador). A próxima tela que o usar tenta de novo. */
  onError?: () => void
}

/** Com `src`, ou com o código dentro e um `id`. O código roda como está: nunca ponha nele texto de quem visita. */
export type ScriptProps = TagProps &
  Options &
  ({ src: string; children?: never } | { id: string; src?: never; children: string })

/** Pelo `src` ou `id`: os que já carregaram ou estão carregando. */
const scripts = new Map<string, Promise<void>>()

function insert(attributes: TagProps, code: string | undefined): Promise<void> {
  const script = document.createElement('script')
  for (const [name, value] of Object.entries(attributes)) {
    if (value === undefined || value === null) continue
    if (name in script) Reflect.set(script, name, value)
    else script.setAttribute(name, String(value))
  }
  if (code !== undefined) {
    script.textContent = code
    document.body.append(script)
    return Promise.resolve()
  }
  return new Promise((resolve, reject) => {
    script.onload = () => resolve()
    script.onerror = () => {
      script.remove()
      reject(new Error(`O script ${script.src} não carregou`))
    }
    document.body.append(script)
  })
}

/** Depois que a página carregou e o navegador ficou parado. Devolve como desistir. */
function whenIdle(run: () => void): () => void {
  let cancel = () => {}
  const wait = () => {
    // O Safari não tem requestIdleCallback.
    if ('requestIdleCallback' in window) {
      const id = window.requestIdleCallback(run)
      cancel = () => window.cancelIdleCallback(id)
    } else {
      const timer = setTimeout(run, 200)
      cancel = () => clearTimeout(timer)
    }
  }
  if (document.readyState === 'complete') wait()
  else {
    window.addEventListener('load', wait, { once: true })
    cancel = () => window.removeEventListener('load', wait)
  }
  return () => cancel()
}

export function Script({
  strategy = 'afterInteractive',
  onLoad,
  onReady,
  onError,
  children,
  ...attributes
}: ScriptProps) {
  const key = attributes.src ?? attributes.id ?? ''
  const load = useEffectEvent(() => {
    const known = scripts.get(key)
    if (known) return known
    const loading = insert(attributes, children)
    scripts.set(key, loading)
    loading.then(onLoad, () => scripts.delete(key))
    return loading
  })
  const ready = useEffectEvent(() => onReady?.())
  const failed = useEffectEvent(() => onError?.())

  // biome-ignore lint/correctness/useExhaustiveDependencies: outro script é outro `key`
  useEffect(() => {
    let here = true
    const start = () =>
      void load().then(
        () => here && ready(),
        () => here && failed(),
      )
    const cancel = strategy === 'lazy' ? whenIdle(start) : void start()
    return () => {
      here = false
      cancel?.()
    }
  }, [key, strategy])

  return null
}
