// Validação da entrada de uma Server Action com os schemas do Elysia.
import type { TSchema } from '@sinclair/typebox'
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

  describe('o valor chega no tipo do schema, e o limite vale', () => {
    const one = (field: TSchema, ...values: (string | File)[]) => {
      const data = new FormData()
      for (const value of values) data.append('v', value)
      const input = parseInput(t.Object({ v: field }), data)
      return input.ok ? input.data.v : 'erro'
    }
    const png = (size = 1) => new File([new Uint8Array(size)], 'a.png', { type: 'image/png' })

    it.each<[string, TSchema, [string, unknown][]]>([
      [
        'Numeric',
        t.Numeric({ minimum: 1, maximum: 10 }),
        [
          ['1', 1],
          ['2.5', 2.5],
          ['10', 10],
          ['0', 'erro'],
          ['-5', 'erro'],
          ['10.1', 'erro'],
          ['', 'erro'],
          ['1x', 'erro'],
        ],
      ],
      [
        'Numeric sem limite',
        t.Numeric(),
        [
          ['-5', -5],
          ['0', 0],
          ['1e400', 'erro'],
          ['NaN', 'erro'],
        ],
      ],
      [
        'Integer',
        t.Integer({ minimum: 1, maximum: 3 }),
        [
          ['1', 1],
          ['3', 3],
          ['0', 'erro'],
          ['4', 'erro'],
          ['1.5', 'erro'],
          ['', 'erro'],
        ],
      ],
      [
        'Number',
        t.Number({ minimum: 1 }),
        [
          ['1', 1],
          ['1.5', 1.5],
          ['0', 'erro'],
          ['', 'erro'],
          ['1e400', 'erro'],
        ],
      ],
      [
        'BooleanString',
        t.BooleanString(),
        [
          ['true', true],
          ['false', false],
          ['on', true],
          ['', 'erro'],
          ['sim', 'erro'],
        ],
      ],
      [
        'Boolean',
        t.Boolean(),
        [
          ['on', true],
          ['true', true],
          ['false', false],
          ['sim', 'erro'],
        ],
      ],
      [
        'Date',
        t.Date({ minimumTimestamp: Date.UTC(2026, 0, 1) }),
        [
          ['2026-01-01', new Date('2026-01-01')],
          ['2026-01-02T10:00:00Z', new Date('2026-01-02T10:00:00Z')],
          ['2025-12-31', 'erro'],
          ['2026-13-40', 'erro'],
          ['', 'erro'],
        ],
      ],
      [
        'ObjectString',
        t.ObjectString({ n: t.Numeric({ minimum: 1 }) }),
        [
          ['{"n":"2","extra":1}', { n: 2 }],
          ['{"n":0}', 'erro'],
          ['{"n":"0"}', 'erro'],
          ['{}', 'erro'],
          ['{', 'erro'],
          ['', 'erro'],
        ],
      ],
      [
        'ArrayString',
        t.ArrayString(t.Number(), { minItems: 1 }),
        [
          ['[1,2]', [1, 2]],
          ['[]', 'erro'],
          ['["x"]', 'erro'],
          ['', 'erro'],
        ],
      ],
      [
        'NumericEnum',
        t.NumericEnum({ a: 1, b: 2 }),
        [
          ['2', 2],
          ['3', 'erro'],
          ['', 'erro'],
        ],
      ],
      [
        'UnionEnum',
        t.UnionEnum(['a', 'b']),
        [
          ['a', 'a'],
          ['c', 'erro'],
          ['', 'erro'],
        ],
      ],
      [
        'UnionEnum com números',
        t.UnionEnum([1, 2]),
        [
          ['2', 2],
          ['3', 'erro'],
        ],
      ],
      [
        'Nullable',
        t.Nullable(t.Integer({ minimum: 1 })),
        [
          ['2', 2],
          ['1.5', 'erro'],
          ['0', 'erro'],
        ],
      ],
      [
        'String com formato',
        t.String({ format: 'email' }),
        [
          ['a@b.co', 'a@b.co'],
          ['a@', 'erro'],
          ['', 'erro'],
        ],
      ],
    ])('%s', (_name, field, cases) => {
      for (const [value, expected] of cases) expect([value, one(field, value)]).toEqual([value, expected])
    })

    it('File e Files: tamanho, quantidade e sempre uma lista em Files', () => {
      const file = t.File({ type: 'image', maxSize: 3 })
      expect(one(file, png(3))).toBeInstanceOf(File)
      expect(one(file, png(4))).toBe('erro')
      expect(one(file, 'texto')).toBe('erro')
      expect(one(t.Nullable(t.File()), png())).toBeInstanceOf(File)
      const files = t.Files({ maxItems: 2 })
      expect(one(files, png())).toHaveLength(1)
      expect(one(files, png(), png())).toHaveLength(2)
      expect(one(files, png(), png(), png())).toBe('erro')
    })

    it('dentro de listas e objetos, com o caminho e a mensagem do campo', () => {
      const Order = t.Object({
        items: t.Array(t.Object({ id: t.Numeric({ minimum: 1, error: 'Produto inválido' }) }), { maxItems: 2 }),
      })
      expect(parseInput(Order, { items: [{ id: '7', price: 1 }] })).toEqual({ ok: true, data: { items: [{ id: 7 }] } })
      expect(parseInput(Order, { items: [{ id: 1 }, { id: '-1' }] })).toEqual({
        ok: false,
        errors: { 'items.1.id': 'Produto inválido' },
      })
      expect(parseInput(Order, { items: [{ id: 1 }, { id: 1 }, { id: 1 }] })).toMatchObject({ ok: false })
      expect(parseInput(Order, { items: 'x' })).toMatchObject({ ok: false })
    })

    it('a mensagem do schema aparece quando o limite não é respeitado', () => {
      const Price = t.Object({ price: t.Numeric({ minimum: 0.01, error: 'Preço inválido.' }) })
      expect(parseInput(Price, form([['price', '-5']]))).toEqual({ ok: false, errors: { price: 'Preço inválido.' } })
      const input = parseInput(Price, form([['price', '12.5']]))
      expect(input.ok && input.data.price.toFixed(2)).toBe('12.50')
    })

    it('a conversão de um Transform próprio vale no valor e no tipo', () => {
      const Tags = t.Object({
        tags: t
          .Transform(t.String())
          .Decode((text) => text.split(','))
          .Encode((list) => list.join(',')),
      })
      const input = parseInput(Tags, form([['tags', 'a,b']]))
      expect(input.ok && input.data.tags.map((tag) => tag.toUpperCase())).toEqual(['A', 'B'])
    })
  })
})
