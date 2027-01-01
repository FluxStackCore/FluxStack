# Erros no desenvolvimento

O que o `bun run dev` acrescenta ao servidor. O código está em `@core/dev/`; em produção nada disso existe.

## A tela de erro

Aparece por cima da página com a mensagem, o arquivo original, a linha marcada, a causa e, nos erros mais comuns, o que
fazer. **Abrir no editor** usa o editor aberto (ou a variável `LAUNCH_EDITOR`). `Esc` fecha: fica um botão no canto. Ao
salvar a correção, ela some sozinha.

| Erro                                                        | Quem conta                                                        |
| ----------------------------------------------------------- | ----------------------------------------------------------------- |
| Compilação, import que não existe, nome que não é exportado | Vite e `@core/dev/check-exports.ts`                                |
| Página ou componente no servidor                            | `reportError()`, com a linha achada pelo mapa do Vite             |
| Tela no navegador, promessa sem `catch`, hidratação         | `@core/dev/overlay.ts`, que manda ao servidor para achar a linha   |
| Server Action, rota da API, tarefa, `after()`               | `reportError()`                                                   |
| Live Component: erro na action                              | `reportError()`                                                   |
| Live Component: action, campo ou componente recusado        | `LiveServer({ onRefused })`                                       |
| O servidor não ligou                                        | `@core/dev/boot-error.ts`, que atende na mesma porta até ele ligar |

`LiveError` lançado por você e `LiveError` de login não aparecem: são respostas esperadas.

Configuração recusada ao ligar (`config/`): uma linha por variável, com o que ela precisa ser e o valor recebido, e em
"o que fazer" as linhas que faltam no `.env`. O erro é reconhecido pelo `code` (`CONFIG_INVALID`) que o
`@fluxstack/config` seguinte ao 1.1.0 põe nele, e as variáveis que faltam, pelo `code` e pelo `env` de cada item de
`errors`. Com o 1.1.0 instalado, pelo texto em inglês (`@core/dev/describe.ts`).

## Quem vê

Só quem abre o site nesta máquina: conexão local, com `localhost` no endereço e sem `X-Forwarded-For`
(`@core/utils/local-visitor.ts`). Com `HOST=0.0.0.0`, quem chega pela rede ou por um túnel recebe "Erro interno do
servidor". O código das telas continua indo ao navegador de quem abre o site, como em qualquer servidor de
desenvolvimento: não abra o dev para quem não pode vê-lo.

## O terminal

- Uma linha por página ou chamada da API: `POST /api/users 422 em 3 ms — body /email: email: campo obrigatório`. Os pedidos do
  próprio framework não aparecem. `ENABLE_REQUEST_LOGGING=false` tira todas.
- O erro sai inteiro uma vez; repetido, vira `✖ De novo: ...`.
- Erros de tipo vêm do `tsc`, alguns segundos depois de salvar.
- `VITE_LOG_LEVEL=info` mostra o log do Vite como ele é.
- Com `LOG_FORMAT=json` ou `LOG_TO_FILE=true` o log sai no formato de produção, e a tela de erro continua.

## Acrescentar um "o que fazer"

- Erro de biblioteca: uma linha em `HINTS`, em `@core/dev/hints.ts`.
- Erro seu: termine a mensagem com `\nO que fazer: ...`. Para apontar um lugar que não está na pilha, ponha antes uma
  linha `    em app/caminho/arquivo.ts:10:3`.

```typescript
throw new Error('O pedido não tem itens.\nO que fazer: chame addItem() antes de fechar.')
```
