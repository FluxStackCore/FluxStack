// Validação da entrada de uma Server Action com os schemas do Elysia.
import { describe, expect, it } from 'vitest'
import { parseInput, t } from '@server/action'

const Comment = t.Object({
  text: t.String({ minLength: 1, maxLength: 10, error: 'Escreva até 10 letras' }),
  stars: t.Optional(t.Number({ minimum: 1 })),
  tags: t.Optional(t.Array(t.String())),
  agree: t.Optional(t.Boolean()),
})

function form(entries: [string, string][]) {
  const data = new FormData()
  for (const [name, value] of entries) data.append(name, value)
  return data
}

describe('parseInput', () => {
  it('converte campos de formulário e descarta o que não está no schema', () => {
    const input = parseInput(
      Comment,
      form([
        ['text', 'oi'],
        ['stars', '4'],
        ['tags', 'a'],
        ['agree', 'on'],
        ['admin', 'true'],
        ['$ACTION_ID_x', ''],
      ]),
    )
    expect(input).toEqual({ ok: true, data: { text: 'oi', stars: 4, tags: ['a'], agree: true } })
    if (input.ok) {
      const text: string = input.data.text // o tipo vem do schema
      expect(text).toBe('oi')
    }
  })

  it('campo repetido vira lista; em campo simples é erro', () => {
    expect(
      parseInput(
        Comment,
        form([
          ['text', 'oi'],
          ['tags', 'a'],
          ['tags', 'b'],
        ]),
      ),
    ).toMatchObject({ data: { tags: ['a', 'b'] } })
    expect(
      parseInput(
        Comment,
        form([
          ['text', 'oi'],
          ['text', 'x'],
        ]),
      ),
    ).toMatchObject({ ok: false })
  })

  it('campo opcional vazio conta como ausente', () => {
    expect(
      parseInput(
        Comment,
        form([
          ['text', 'oi'],
          ['stars', ''],
        ]),
      ),
    ).toEqual({ ok: true, data: { text: 'oi' } })
  })

  describe('campo de arquivo em que ninguém escolheu nada', () => {
    // O que o navegador manda: um arquivo sem nome e sem conteúdo.
    const blank = () => {
      const part = 'Content-Disposition: form-data; name="foto"; filename=""\r\nContent-Type: application/octet-stream'
      const headers = { 'content-type': 'multipart/form-data; boundary=x' }
      return new Response(`--x\r\n${part}\r\n\r\n\r\n--x--\r\n`, { headers }).formData()
    }

    it('opcional: conta como ausente', async () => {
      for (const foto of [t.File({ type: 'image/png' }), t.Files(), t.Array(t.File())])
        expect(parseInput(t.Object({ foto: t.Optional(foto) }), await blank())).toEqual({ ok: true, data: {} })
    })

    it('obrigatório: é erro, com a mensagem do schema', async () => {
      const input = parseInput(t.Object({ foto: t.File({ error: 'Escolha a foto' }) }), await blank())
      expect(input).toEqual({ ok: false, errors: { foto: 'Escolha a foto' } })
      expect(parseInput(t.Object({ foto: t.Files() }), await blank()).ok).toBe(false)
    })

    it('arquivo escolhido chega, mesmo sem conteúdo', () => {
      const data = new FormData()
      data.append('foto', new File([], 'vazio.txt'))
      expect(parseInput(t.Object({ foto: t.Optional(t.File()) }), data)).toMatchObject({
        ok: true,
        data: { foto: { name: 'vazio.txt' } },
      })
    })
  })

  it('erros por campo, com a mensagem do schema', () => {
    expect(
      parseInput(
        Comment,
        form([
          ['text', ''],
          ['stars', '0'],
        ]),
      ),
    ).toEqual({
      ok: false,
      errors: { text: 'Escreva até 10 letras', stars: 'Valor inválido' },
    })
    expect(parseInput(Comment, form([]))).toMatchObject({ ok: false, errors: { text: 'Escreva até 10 letras' } })
  })

  it('aceita objetos e recusa o resto sem lançar', () => {
    expect(parseInput(Comment, { text: 'oi', extra: 1 })).toEqual({ ok: true, data: { text: 'oi' } })
    for (const bad of [null, undefined, 'x', 3, [], () => {}])
      expect(parseInput(Comment, bad)).toMatchObject({ ok: false })
  })

  it('__proto__ não altera protótipo', () => {
    const input = parseInput(
      Comment,
      form([
        ['__proto__', 'x'],
        ['text', 'oi'],
      ]),
    )
    expect(input).toEqual({ ok: true, data: { text: 'oi' } })
    const json: unknown = JSON.parse('{"text":"oi","__proto__":{"admin":true}}')
    const parsed = parseInput(Comment, json)
    expect(parsed.ok && 'admin' in parsed.data).toBe(false)
    expect('admin' in {}).toBe(false)
  })
})
