# Interface

Leia antes de criar ou mudar uma tela. Os tokens ficam em `web/src/estilo.css`, em `:root`.

## Para quem
- **Associado:** entra pelo celular, às vezes com pressa ou preocupação. Precisa achar o boleto sem aprender nada.
- **Equipe:** passa o dia no painel, quase sempre no computador. Precisa ver quem espera há mais tempo e responder sem trocar de tela.

A entrada é uma só, em `/`: um campo aceita CPF ou e-mail. CPF recebe código e abre a conversa; e-mail pede a senha e abre a área do perfil. Quem decide o acesso é o servidor. Depois de entrar, as áreas não se misturam: o associado vê a cena com o atendente e uma conversa. A equipe vê o menu lateral, que só mostra o que o perfil permite.

## Princípios
1. O que a pessoa veio fazer aparece primeiro. Nada de painel de boas-vindas.
2. Um botão cheio por tela. Os outros são contornados.
3. Cor de estado (`--ok`, `--warn`, `--err`) só para estado, e sempre com texto ou ícone junto.
4. Tinta escura, papel e o amarelo do fone (`--sinal`) são a marca. O amarelo não vira cor de aviso; aviso é laranja (`--warn`).
5. O movimento explica: de onde veio, para onde foi, o que mudou. O único movimento contínuo do painel é o fundo, discreto e com botão de pausa.

## Regras
- **Cor:** componente usa o nome do papel (`--acc`, `--txt-2`), nunca o valor. Cada token tem o claro e o escuro no mesmo lugar, com `light-dark()`.
- **Contraste:** texto 4,5:1; borda de campo, 3:1. Os pares estão em [pares.txt](pares.txt). Mudou um token, atualize o par e confira.
- **Fonte:** Figtree, servida pelo próprio projeto. Números em coluna usam `tabular-nums` e alinham à direita.
- **Raios:** `--r-1` para itens pequenos, `--r-2` para controles, `--r-3` para blocos.
- **Toque:** botão principal com 44 px de altura; o pequeno, 36 px.
- **Largura toda:** tela não tem largura máxima. Blocos vão em `.lado-a-lado` e campos em `.campos`, que ganham colunas quando sobra espaço; só o texto corrido tem limite.
- **Larguras conferidas:** 375, 768, 1024, 1440, 1866 e 2560 px. Abaixo de 720 px, tabela vira lista e o menu vai para baixo.
- **Toda tela tem:** carregando, vazio, erro com "tentar de novo" e sem permissão.

## Movimento
- Durações: 120 a 200 ms para resposta, 250 a 350 ms para entrada e troca, 450 ms para o tema, 700 ms para gráfico. Curva `--sair`.
- Anima `transform`, `opacity` e `clip-path`. As exceções são curtas e sem repetição: a largura do menu e a abertura do campo de senha.
- Animação nova entra no bloco `:root:not([data-parado])` do fim do `estilo.css`, dentro do `prefers-reduced-motion`. Em JavaScript, pergunte a `podeAnimar()` (`movimento.ts`).
- **Tema** (`tema.tsx`): a página inteira muda de luz por igual, sem borda nem forma atravessando a tela. No botão, o sol vira lua. Sem View Transitions, troca na hora.
- **Fundo** (`ceu.tsx`): a luz fica onde o sol estaria naquela hora; no escuro há estrelas. Só aparece a partir de 900 px, sem canvas nem filtro.

## Peças prontas
| Peça | Quando usar |
|---|---|
| `Tabela` (`tabela.tsx`) | Toda tabela. Ordem pelo valor bruto, busca sem acento, filtro por coluna com `filtro` e páginas. "O que couber" mede a tela. O estado fica no endereço; a segunda tabela da tela usa `apoio` |
| `Paginador`, `ordenar` | Lista que não é tabela, como Chamados |
| `avisar`, `avisarErro`, `avisarResultado` (`avisos.tsx`) | Todo resultado de ação, certo ou errado. Flutua, some sozinho (4 s ou 8 s) e para com o mouse ou o foco em cima. Faixa fixa só para um estado que continua valendo |
| `Falha` | A tela não carregou e não há nada para mostrar. Sempre com Tentar de novo. Se já há dados na tela, use `usarErroFlutuante` |
| `Falha` | Erro ao carregar, com "Tentar de novo" |
| `Numero` | Número de destaque, que conta até o valor |
| `Modal` | Já tem entrada, saída e foco no primeiro campo. Só o meio rola: título e rodapé ficam à vista. Clicar fora fecha; com algo digitado, avisa antes. `segurar` impede fechar enquanto há algo que se perderia |

- **Menu:** recolhe para 68 px pelo botão ou com Ctrl+B, e a escolha fica salva. Recolhido, o nome da área aparece no mouse e no teclado.
- **Gráfico:** coluna responde ao mouse e ao foco com os valores, e tem "Ver em tabela".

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
