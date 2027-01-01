import type { CSSProperties } from 'react'

/**
 * As telas de erro e "não encontrada" de quem não tem `_error.tsx` nem `_not-found.tsx`. O estilo vai no elemento: o
 * Tailwind do projeto não lê as classes escritas em node_modules, onde este arquivo pode estar.
 */
const gray = '#99a1af'

export const screen = {
  box: {
    display: 'flex',
    minHeight: 'calc(100vh - 57px)',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    gap: '1rem',
    padding: '0 1rem',
    textAlign: 'center',
  },
  title: { margin: 0, fontSize: '2.25rem', lineHeight: '2.5rem', fontWeight: 900, color: '#fff' },
  text: { margin: 0, color: gray },
  small: { margin: 0, fontSize: '0.75rem', lineHeight: '1rem', color: gray },
  button: {
    border: 0,
    borderRadius: '0.5rem',
    background: '#fff',
    padding: '0.5rem 1.25rem',
    fontSize: '0.875rem',
    lineHeight: '1.25rem',
    fontWeight: 600,
    color: '#000',
    textDecoration: 'none',
  },
} satisfies Record<string, CSSProperties>
