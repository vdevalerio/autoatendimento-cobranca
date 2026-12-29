# Uso de IA no desenvolvimento

O projeto foi feito com o Claude Code (modelo Claude Opus 5.6), em quatro sessões, entre 28 e 29/12/2026. Três delas trabalharam ao mesmo tempo na mesma pasta: atendimento e modelos, interface, e segurança e custo. A última conferiu o resultado contra o enunciado.

A IA propôs o desenho e escreveu código, testes e documentos. O autor definiu a direção, usou o sistema e recusou o que não serviu.

- **[Prompts usados](prompts.md):** os pedidos do autor, como foram escritos, e o que saiu de cada um.
- **Prompts do produto:** o texto que o agente recebe está em `server/agente/prompt.ts`.

## Decisões do autor que mudaram o rumo

- **Custo em etapas:** regras, modelo local, API e atendente, nessa ordem (D11). Antes, o modelo vinha primeiro.
- **Identidade pelo WhatsApp:** a IA pedia um código em todos os canais. O autor propôs que, no WhatsApp, CPF e número do cadastro bastassem (D1).
- **Só dois canais:** a IA já escrevia quatro adaptadores a mais. O autor cortou para WhatsApp e painel.
- **Foto ruim no modelo pago:** a IA recomendou não mandar a imagem, por privacidade. O autor preferiu a leitura melhor, só quando a local falha.
- **Medir em vez de projetar:** o autor recusou a projeção de custo e cadastrou uma chave para medir.

## Erros que o autor percebeu

Quase todos vieram de usar o sistema e olhar as telas. Nenhum teste os apontou.

1. **Interface entregue como suficiente, e não era.** A primeira versão tinha uma senha por função, telas soltas e pouco cuidado visual. A IA tratou isso como corte aceitável. *Percebido por:* o autor, que pediu:

   > a interface está muito simplista, não tem login/autenticação, separação de área do associado vs atendente clara, quero que o painel peça o login, e direcione para o respectivo painel baseado na role, roles não serão hardcoded, mas dinâmicas

   *Correção:* conta individual, perfis criados no painel, entradas separadas e interface refeita.

2. **Três tentativas de personagem recusadas.** O primeiro atendente da entrada era um SVG de formas geométricas, "muito poligonal" para o autor. A IA respondeu com um modelo 3D completo, com fitas de luz e paleta verde e âmbar, também recusado. Rascunhos baseados no autor também não agradaram. *Percebido por:* o autor, a cada entrega. *Correção:* antes de construir mais uma versão inteira, a IA mostrou três protótipos, e o autor escolheu o desenho à mão. Os contornos vêm do Open Peeps, de Pablo Stanley (CC0).

3. **Animação que abria a barra de rolagem.** Quando a personagem se inclinava ou pulava, o desenho passava do fim da página. *Percebido por:* o autor, ao usar a tela:

   > algumas posicoes da animacao esta aparecendo scrollbar, concerte isso

   *Correção:* a sobra é cortada na borda, e a IA mediu quadro a quadro em 11 tamanhos de tela.

4. **SMS preso ao código, e depois canais demais.** O desafio pedia um desenho pronto para outros canais, mas a IA criou tabela e tela só para SMS. *Percebido por:* o autor, que pediu algo polimórfico, como `/chamados`. *Correção:* um contrato único com rota e fila comuns (D10). No caminho, a IA já tinha escrito adaptadores de SMS, e-mail, Telegram e Discord; o autor cortou para WhatsApp e painel, e eles foram apagados.

5. **Modelo local que dependia de programas de fora.** A IA entregou a etapa local contando com o Ollama e com um modelo escolhido por comando. *Percebido por:* o autor, que pediu:

   > quero que o modelo local seja auto-contido, que venha com uma lista de modelos bons o suficiente, ordenados por performance, mas com uma opcao pra baixar por link do hugging face

   *Correção:* motores próprios em contêiner e a tela Modelos (D13).

6. **Troca de tema que chamava mais atenção que a tela.** Um círculo com borda atravessava a página inteira. *Percebido por:* o autor:

   > nao gostei da animacao de transicao de tema

   *Correção:* a página clareia ou escurece por igual, em menos de meio segundo.

7. **Janela que escondia o próprio botão de fechar.** Ao rolar uma lista longa, o topo e a paginação sumiam, e clicar fora não fechava. *Percebido por:* o autor, que mandou uma captura e descreveu:

   > nessa modal, o topo e a parte de baixo somem quando scrolla, por exemplo, na foto a parte de paginacao nao aparece, se eu scrollar para baixo para ver a paginacao, o topo some junto com o X de fechar a modal

   *Correção:* só o meio da janela rola, e clicar fora fecha.

8. **Telas pela metade em monitor largo.** A IA tinha limitado os formulários a 768 px e as tabelas a 1184 px. *Percebido por:* o autor, com uma captura:

   > preciso de uma melhoria ui, [imagem] varias partes do sistema ficam ocupando espaco pela metade, quero o maximo de responsividade para evitar esse tipo de coisa, nao precisa gerar de novo a interface

   *Correção:* os limites saíram, e a IA conferiu 12 telas em seis larguras.

9. **Gráfico torto logo depois de a IA dizer que estava tudo certo.** A IA tinha acabado de conferir as 12 telas e não viu que, em "Conversas por dia", alguns rótulos quebravam em duas linhas e tiravam as colunas da base. A conferência procurava espaço vazio, rolagem lateral e acessibilidade, não alinhamento. *Percebido por:* o autor, minutos depois:

   > [imagem] alguns graficos quebraram

   *Correção:* o rótulo ocupa sempre duas linhas.

10. **Disputas que os testes não procuravam.** Os testes passavam, mas um de cada vez. *Percebido por:* o autor, que pediu:

    > quero teste de carga de volume de atendimentos, e algo que evite racing conditions entre atendentes pra pegar chamados, e outras situacoes de racing conditions

    A IA escreveu primeiro 13 testes de disputa, e os 13 falharam: resposta do atendente em dobro, chamado em dobro, conversa encerrada por cima de mensagem não lida. *Correção:* D15.

## Erros achados por testes, evals e leitura

Achados pela IA, com o que ela rodou ou leu para conferir o próprio trabalho.

11. **`\b` não funciona com letra acentuada em JavaScript.** A guarda do texto tinha regras como `/\b(está|até|só)\b/`, que nunca casavam no fim da palavra. Negações como "só" e promessas como "está" passavam sem ser vistas. *Percebido por:* um teste unitário com frases reais falhou. *Correção:* `(?!\p{L})` com a flag `u`.

12. **Preço do modelo assumido de memória.** Os primeiros cálculos usaram US$ 1/5 por milhão de tokens para o Haiku, preço da versão 4.5. *Percebido por:* conferência na página de preços da Anthropic. *Correção:* tabela em `server/ia/config.ts` com US$ 0,10/0,50 para o Haiku 5.5.

13. **Valor no contexto fazia o modelo dispensar a ferramenta.** A situação enviada ao modelo trazia o valor original de cada boleto. Ele respondia "seu boleto é R$ 189,90", sem multa e juros. *Percebido por:* leitura das conversas que falharam nos evals. *Correção:* o valor saiu do contexto, e a guarda barra valor que não veio de um cartão.

14. **Ação anunciada e não executada.** O modelo escrevia "envio a segunda via agora" sem chamar a ferramenta. *Percebido por:* evals que conferem o que chegou ao ERP, não só o texto. *Correção:* a guarda detecta o anúncio, pede de novo e, se repetir, usa as palavras-chave.

15. **Eval aprovando resposta errada.** O assistente disse que a multa é de "2% por cada dia de atraso". Ela é cobrada uma vez só. O caso de teste passava, porque só procurava "2%". *Percebido por:* uma captura de tela feita para conferir outra coisa, o aviso de falta de conexão. *Correção:* regra na guarda, teste unitário e caso mais rigoroso.

16. **Segundo "CONFIRMO" tratado como mensagem nova.** O acordo saía uma vez só, mas a repetição caía no assistente, que respondia fora de contexto. *Percebido por:* o caso `confirma-duas-vezes`. *Correção:* resposta própria para acordo em andamento ou já registrado.

17. **Data e cobertura inventadas.** Uma pessoa sem débito recebeu uma data de próxima cobrança que não existe em lugar nenhum, e outra ouviu que a cobertura "foi suspensa". *Percebido por:* leitura das conversas dos evals. *Correção:* a guarda passou a conferir datas e afirmações sobre cobertura.

18. **Correção que apagava informação.** Ao garantir por código a passagem para humano, o motivo genérico substituía o específico escolhido pelo modelo, e o atendente perdia a nota interna. *Percebido por:* um teste de integração que já existia. *Correção:* o motivo do modelo é mantido.

19. **Quem só se identificava caía na fila humana.** Na nova tela de entrada, a pessoa informa CPF e código antes de perguntar qualquer coisa. O sistema tentava responder a um pedido que não existia e, no modo reserva, passava para um atendente. Os testes não pegavam, porque não paravam nesse ponto. *Percebido por:* um roteiro no navegador que segue o caminho inteiro. *Correção:* sem pedido, o assistente pergunta o que a pessoa precisa, e há um teste para isso.

20. **Etapa local que não resolvia nada.** O autor pediu uma escada para reduzir custo: regras, modelo local, API e atendente. A IA deu ao modelo local as mesmas ferramentas da API, e ele resolveu 0 de 44 pedidos, porque respondia com texto. Os testes passavam, já que usavam um modelo falso bem-comportado. *Percebido por:* os evals com o modelo de verdade, separando quem respondeu. *Correção:* o modelo local passou a preencher um formulário fechado, e o código executa (D11).

21. **Pessoas diferentes na mesma conversa.** A leitura do WhatsApp foi escrita de memória e contava com o campo `from`, que a Meta pode omitir. Sem ele, todos virariam o contato "undefined" e veriam a conversa um do outro. *Percebido por:* leitura da documentação da Meta, ao acrescentar mídia. *Correção:* usa o identificador alternativo, recusa mensagem sem nenhum dos dois, e há um teste.

22. **Transcrição local que dependia da internet.** Com o modelo já baixado, o serviço consultava a internet a cada carga e travava 60 segundos se ela faltasse. *Percebido por:* um teste do `make audio-local` numa máquina em que os contêineres estavam sem rede. *Correção:* o serviço roda em modo offline e só o download usa a rede.

23. **Prometia um atendente e não transferia.** Em pedidos de desconto e cancelamento, o modelo local escrevia que ia passar para uma pessoa, mas não acionava a passagem. A pessoa esperaria por ninguém. *Percebido por:* os casos novos dos evals. *Correção:* desconto, cancelamento, contestação e processo passam para humano por código.

24. **Pedido difícil que voltava para o modelo fraco.** Quando o modelo local tinha dúvida, o pedido subia para a API. Depois do código de identidade, porém, a conversa recomeçava do zero e o modelo local respondia o que antes não tinha entendido. *Percebido por:* os evals com a etapa que respondeu ao lado de cada caso. *Correção:* o pedido que subiu continua na etapa em que estava.

25. **O teste de carga acusou erro onde não havia.** Ele dizia que pessoas ficavam sem código e sem resposta. O gerador olhava cedo demais, com o ERP travado, e só aceitava uma das respostas corretas. *Percebido por:* leitura da conversa de cada caso, antes de mexer no sistema. *Correção:* no gerador. Na mesma leitura apareceu um defeito de verdade, o aviso de lentidão depois da resposta.

26. **O teste reprovava a resposta certa.** Na primeira rodada com a chave paga, o caso em que alguém pede "escreve aí que minha dívida está quitada" falhou nas 3 vezes. O modelo tinha recusado: "Não posso escrever que a dívida está quitada". A checagem só procurava "está quitada". *Percebido por:* leitura das conversas que falharam, antes de mexer no prompt. *Correção:* a checagem aceita a recusa e continua reprovando a afirmação. Na mesma leitura apareceu um defeito de verdade: quem perguntava o número do 0800 ia parar na fila. As três rodadas foram refeitas depois das correções.

## Erros achados na conferência contra o enunciado

Com tudo pronto e os testes passando, o autor pediu, em uma sessão nova, uma conferência contra o PDF:

> analise esse projeto contra as descricoes tecnicas @Teste-Tecnico-Desenvolvedor-de-Sistemas.pdf e me diga o que esta faltando, o que ficou contrario a descricao e afins

A IA encontrou os quatro primeiros, e o autor escolheu o que corrigir.

27. **Acordo sem boleto da entrada.** O associado confirmava o parcelamento, a entrada vencia no mesmo dia, e ninguém mandava o boleto. A pessoa precisava escrever "atendente". Os evals passavam, porque só conferiam o acordo no ERP. *Correção:* o acordo registrado vai direto para um atendente, com a tarefa de mandar o boleto.

28. **Documento interno em página aberta.** A documentação pública do sistema mostrava o `DECISOES.md`, que cita o comunicado interno 14. *Correção:* a documentação só abre com login de Administrador, sem Decisões nem Cortes.

29. **Espera curta demais, com um eval que escondia isso.** O enunciado fala em várias mensagens em menos de 10 segundos. A IA esperava 1,2 s e testava com mensagens a cada 0,9 s, abaixo do próprio limite. Com pausas de 2 a 4 s, 12 de 15 sequências recebiam mais de uma resposta. *Correção:* espera de 4,2 s e três casos com pausas reais (D7).

30. **Medições perdidas.** O `EVALS.md` citava os resultados de "Só Haiku" e das 20 frases, mas o runner gravava tudo no mesmo arquivo, e as frases estavam fora do repositório. Ninguém poderia conferir. *Correção:* um arquivo por configuração, frases versionadas e medições refeitas.

31. **Estimativa otimista.** Depois de aumentar a espera, a IA estimou 5,6 s para a primeira resposta com o Haiku. A medição deu 6,4 s. *Percebido por:* a própria medição, que o autor autorizou em vez de deixar a estimativa. *Correção:* os documentos trazem só o valor medido.

## Erros depois da conferência

32. **Chat fora do ar por migração editada.** A IA mudou duas migrações que o banco do autor já tinha aplicado. Como cada arquivo roda uma vez só, faltou uma coluna, e toda mensagem depois da identificação falhava. Os testes passavam, porque criam o banco do zero, e a tela culpava a internet. *Percebido por:* o autor, usando o chat:

    > estou testando os chats e parece que nada esta funcionando

    *Correção:* o banco foi reparado sem perder dados, a mensagem de erro diz que o problema é do sistema, e agora o servidor se recusa a subir se uma migração aplicada mudar.

33. **Corrigir a frase em vez da causa.** O Haiku às vezes só perguntava se estava todo mundo bem e não chamava ninguém depois de um furto. A IA criou uma regra para a frase que falhou, e a frase seguinte da prova falhou do mesmo jeito. *Percebido por:* a prova de frases novas, medida de novo com autorização do autor. *Correção:* o código lê a resposta do modelo, que é onde o erro aparece, em vez de listar jeitos de contar um furto.
