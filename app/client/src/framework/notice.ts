// Aviso no rodapé, fora da árvore do React: a página e o que foi digitado continuam como estão.

let dismiss = () => {}

/** Resolve com `true` no clique do botão, e com `false` se `signal` cancelar ou outro aviso tomar o lugar. */
export function showNotice(message: string, action: string, signal?: AbortSignal): Promise<boolean> {
  dismiss()
  if (signal?.aborted) return Promise.resolve(false)
  return new Promise((resolve) => {
    const box = document.createElement('div')
    box.setAttribute('role', 'alert')
    box.className =
      'fixed inset-x-4 bottom-4 z-50 mx-auto flex max-w-xl items-center gap-4 rounded-lg border border-white/20 bg-black px-4 py-3 text-sm text-white'
    const text = document.createElement('p')
    text.textContent = message
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'shrink-0 rounded-lg bg-white px-4 py-2 font-semibold text-black'
    button.textContent = action
    box.append(text, button)

    const close = (accepted: boolean) => {
      box.remove()
      resolve(accepted)
    }
    dismiss = () => close(false)
    button.addEventListener('click', () => close(true))
    signal?.addEventListener('abort', () => close(false), { once: true })
    document.body.append(box)
  })
}
