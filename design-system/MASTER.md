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
4. Tinta escura, papel e o amarelo do fone (`--sinal`) são a marca. O amarelo não vira cor de aviso; aviso é laranja (`--warn`).
5. A animação fica na entrada. Dentro do painel, o movimento só confirma uma ação.

## Regras
- **Cor:** componente usa o nome do papel (`--acc`, `--txt-2`), nunca o valor. Cada token tem o claro e o escuro no mesmo lugar, com `light-dark()`.
- **Contraste:** texto 4,5:1; borda de campo, 3:1. Os pares estão em [pares.txt](pares.txt). Mudou um token, atualize o par e confira.
- **Fonte:** Figtree, servida pelo próprio projeto. Números em coluna usam `tabular-nums` e alinham à direita.
- **Raios:** `--r-1` para itens pequenos, `--r-2` para controles, `--r-3` para blocos.
- **Toque:** botão principal com 44 px de altura; o pequeno, 36 px.
- **Larguras conferidas:** 375, 768, 1024 e 1440 px. Abaixo de 720 px, tabela vira lista e o menu vai para baixo.
- **Toda tela tem:** carregando, vazio, erro com "tentar de novo" e sem permissão.

## A atendente da entrada
Desenho à mão em SVG, sem biblioteca (`web/src/mascote.tsx`). Os contornos do corpo, do cabelo e do rosto vêm do [Open Peeps](https://www.openpeeps.com), de Pablo Stanley, em domínio público (CC0). Eles ficam em `web/src/traco.ts`, separados em partes para cada uma se mexer sozinha. Fone, boca falando, olhos fechados, objetos e animação são deste projeto.

| Quando | O que ela faz |
|---|---|
| Mexer o cursor ou mudar de campo | Olha para lá; olhos, rosto e cabeça andam em ritmos diferentes |
| Digitar | Acompanha o fim do texto e o notebook "bate" a cada tecla |
| Campo de senha | Fecha os olhos e vira o rosto |
| Erro / acerto | Balança a cabeça, preocupada / pula, ri e solta papel picado |
| Clicar nela, no relógio, no boleto ou no café | Cumprimenta, diz a hora certa, explica ou troca o notebook pela caneca |
| Ninguém mexe por 22 s | Pausa para o café |

- O relógio mostra a hora real, com sol ou lua. É ele que diz "24 horas".
- Só anima `transform`, `translate`, `scale`, `rotate` e `opacity`.
- O botão de pausa para tudo e a escolha fica salva. Quem pede menos movimento no sistema já começa com tudo parado. Com a aba escondida, a animação também para.
- A tinta não muda no tema escuro: o desenho ganha um contorno claro.
- O fundo é um só para a cena e para o formulário, sem divisão entre os dois.
