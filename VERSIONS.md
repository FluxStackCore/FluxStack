# Versões e suporte

O FluxStack usa três números: `1.26.0`.

| Número | Quando muda | Pode pedir mudança no seu projeto? |
| --- | --- | --- |
| Terceiro (`1.26.0` → `1.26.1`) | correção de defeito ou de segurança | Não |
| Segundo (`1.26` → `1.27`) | recurso novo | Às vezes, e sempre com aviso (veja abaixo) |
| Primeiro (`1` → `2`) | mudança grande, como nos imports do framework | Sim, com guia de migração |

## Mudança que quebra

O framework é o pacote `fluxstack`, e `app/`, `config/` e `vite.config.ts` são arquivos seus, que partiram de um modelo.
Uma versão com o segundo número novo pode mudar os dois, e pedir ajuste no seu código. Quando isso acontece:

1. o `CHANGELOG.md` lista o ajuste na seção **Mudanças que pedem atenção ao atualizar**, com o que fazer;
2. o comando `bunx create-fluxstack@latest upgrade` mostra essas linhas e faz a troca num branch separado, para
   você conferir antes de aceitar;
3. quando dá para manter o jeito antigo funcionando, ele continua valendo por pelo menos uma versão, com um
   aviso no terminal.

Uma versão que só muda o terceiro número chega com `bun update fluxstack` e nunca pede ajuste. Se pedir, é defeito: abra
uma issue. Por isso o projeto pede o pacote com `~`, que aceita a 1.27.1 e não a 1.28. Se o pacote instalado e os arquivos
do projeto forem de versões que não combinam, `bun run dev` e `bun run build` param e dizem o comando a rodar.

Os pacotes `@fluxstack/live*` estão em `0.x`: neles, o segundo número pode quebrar e o terceiro não.

## Quais versões recebem correção

Só a mais recente. Não há versão de suporte longo: o projeto é mantido por uma pessoa.

- Correção de defeito e de segurança sai como versão nova sobre a mais recente (`1.26.0` → `1.26.1`).
- Quem está numa versão anterior recebe a correção ao atualizar. O `upgrade` aceita projetos a partir da 1.20.0.

## Bun e React

- Bun: a versão mínima está em `engines`, no `package.json`. A testada é a do `Dockerfile` gerado pelo build.
- React: `react`, `react-dom` e `react-server-dom-webpack` ficam numa versão exata, iguais entre si, e só mudam
  junto com uma versão do FluxStack. Não atualize uma delas sozinha.

## Quando uma versão sai

Sem calendário. Sai quando está pronta e passou pelos testes; cada uma tem a sua entrada no `CHANGELOG.md`.
