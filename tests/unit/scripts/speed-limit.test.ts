import { describe, expect, it } from 'vitest'
import { overLimit } from '../../../scripts/speed-limit'

describe('check:speed --max', () => {
  it('acusa o build que demora mais sem gastar mais processador: trabalho que virou fila', () => {
    // Medido com a conferência de tipos rodando depois do resto, e não junto.
    expect(overLimit('build, SPA', [1.47, 1.46, 1.5], 1.25)).toBe(true)
    expect(overLimit('build, SPA, processador', [0.86, 0.87, 0.85], 1.25)).toBe(false)
  })

  it('não acusa o relógio do build por causa de uma rodada com a máquina ocupada', () => {
    expect(overLimit('build, SPA', [1.6, 1.02, 1.4], 1.25)).toBe(false)
  })

  it('usa a rodada do meio no processador do build e nas páginas', () => {
    expect(overLimit('build, SPA, processador', [1.1, 1.37, 1.36], 1.25)).toBe(true)
    expect(overLimit('página guardada', [1.1, 1.4, 1.3], 1.25)).toBe(true)
    expect(overLimit('página guardada', [1.1, 1.4, 1.2], 1.25)).toBe(false)
  })

  it('não confere as fases do build nem o que não tem rodada para comparar', () => {
    expect(overLimit('  Pacote do navegador pronto (SPA)', [3, 3, 3], 1.25)).toBe(false)
    expect(overLimit('build, SPA', [], 1.25)).toBe(false)
  })
})
