// Aviso no rodapé, fora da árvore do React: a página e o que foi digitado continuam como estão.

let dismiss = () => {}

/** Resolve com `true` no clique do botão, e com `false` se `signal` cancelar ou outro aviso tomar o lugar. */
export function showNotice(message: string, action: string, signal?: AbortSignal): Promise<boolean> {
  dismiss()
  if (signal?.aborted) return Promise.resolve(false)
  return new Promise((resolve) => {
    const box = document.createElement('div')
    box.setAttribute('role', 'alert')
    // No elemento, e não em classes: o Tailwind do projeto não lê as de node_modules, onde este arquivo pode estar.
    box.style.cssText =
      'position:fixed;left:1rem;right:1rem;bottom:1rem;z-index:50;margin:0 auto;box-sizing:border-box;display:flex;' +
      'max-width:36rem;align-items:center;gap:1rem;border:1px solid rgb(255 255 255/.2);border-radius:.5rem;' +
      'background:#000;padding:.75rem 1rem;font-size:.875rem;line-height:1.25rem;color:#fff'
    const text = document.createElement('p')
    text.style.margin = '0'
    text.textContent = message
    const button = document.createElement('button')
    button.type = 'button'
    button.style.cssText =
      'flex-shrink:0;border:0;border-radius:.5rem;background:#fff;padding:.5rem 1rem;font:inherit;font-weight:600;color:#000'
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
