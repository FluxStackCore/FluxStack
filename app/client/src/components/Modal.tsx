'use client'
import { useLayoutEffect, useRef, type ReactNode } from 'react'

/**
 * Janela por cima da página. É um `<dialog>` do navegador: o teclado fica dentro dela, Esc fecha, o leitor de
 * tela diz o título e o foco volta ao botão que a abriu. Monte-a só enquanto estiver aberta. O foco vai para o
 * primeiro campo: não use `autoFocus`, que faria o navegador esquecer o botão.
 */
export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null)
  // No layout: close() só devolve o foco com o <dialog> ainda na página.
  useLayoutEffect(() => {
    const element = dialog.current
    element?.showModal()
    return () => element?.close()
  }, [])
  return (
    <dialog
      ref={dialog}
      aria-label={title}
      onCancel={(event) => {
        event.preventDefault() // quem fecha é o estado do React
        onClose()
      }}
      // Clique no fundo: só ele é o próprio <dialog>; o conteúdo está no <div>.
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
      className="m-auto w-[calc(100%-2rem)] max-w-sm rounded-lg border border-white/10 bg-[#0b0b10] p-0 text-white shadow-2xl backdrop:bg-black/70"
    >
      <div className="p-5">
        <h3 className="text-lg font-semibold">{title}</h3>
        {children}
      </div>
    </dialog>
  )
}
