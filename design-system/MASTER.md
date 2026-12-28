# Interface

Leia antes de criar ou mudar uma tela. Os tokens ficam em `web/src/estilo.css`, em `:root`.

## Para quem
- **Associado:** entra pelo celular, às vezes com pressa ou preocupação. Precisa achar o boleto sem aprender nada.
- **Equipe:** passa o dia no painel, quase sempre no computador. Precisa ver quem espera há mais tempo e responder sem trocar de tela.

As duas áreas nunca se misturam. O associado vê a cena com o atendente e uma conversa. A equipe vê o menu lateral, que só mostra o que o perfil permite.

## Princípios
1. O que a pessoa veio fazer aparece primeiro. Nada de painel de boas-vindas.
2. Um botão cheio por tela. Os outros são contornados.
3. Cor de estado (`--ok`, `--warn`, `--err`) só para estado, e sempre com texto ou ícone junto.
4. O amarelo do fone (`--sinal`) é a marca. Não vira cor de aviso.
5. A animação fica na entrada. Dentro do painel, o movimento só confirma uma ação.

## Regras
- **Cor:** componente usa o nome do papel (`--acc`, `--txt-2`), nunca o valor. Cada token tem o claro e o escuro no mesmo lugar, com `light-dark()`.
- **Contraste:** texto 4,5:1; borda de campo, 3:1. Os pares estão em [pares.txt](pares.txt). Mudou um token, atualize o par e confira.
- **Fonte:** Figtree, servida pelo próprio projeto. Números em coluna usam `tabular-nums` e alinham à direita.
- **Raios:** `--r-1` para itens pequenos, `--r-2` para controles, `--r-3` para blocos.
- **Toque:** botão principal com 44 px de altura; o pequeno, 36 px.
- **Larguras conferidas:** 375, 768, 1024 e 1440 px. Abaixo de 720 px, tabela vira lista e o menu vai para baixo.
- **Toda tela tem:** carregando, vazio, erro com "tentar de novo" e sem permissão.

## O atendente da entrada
SVG com CSS, sem biblioteca (`web/src/mascote.tsx`). Reage ao formulário: acompanha o que é digitado, tapa os olhos na senha, reage ao erro. A janela alterna dia e noite para dizer "24 horas". Tem botão de pausa e fica parado para quem pede menos movimento no sistema.
