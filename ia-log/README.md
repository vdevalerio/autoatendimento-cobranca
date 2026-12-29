# Uso de IA no desenvolvimento

O projeto foi feito com o Claude Code (modelo Claude Opus 5.6), em uma sessão. O pedido inicial foi este:

> estou fazendo um teste para vaga de desenvolvedor, o desafio está no repositório, leia e implemente

A IA leu o enunciado, propôs o desenho, escreveu código, testes e documentos. O que segue são os pontos em que ela errou e o que revelou cada erro. Os prompts que fazem parte do produto estão em `server/agente/prompt.ts`.

## Onde a IA errou

O 9, o 11, o 12 e o 16 foram apontados pelo autor. Os outros foram achados por testes, evals, leitura de documentação e capturas de tela que a IA rodou.

1. **`\b` não funciona com letra acentuada em JavaScript.** A guarda do texto tinha regras como `/\b(está|até|só)\b/`, que nunca casavam no fim da palavra. Negações como "só" e promessas como "está" passavam sem ser vistas. *Percebido por:* um teste unitário com frases reais falhou. *Correção:* `(?!\p{L})` com a flag `u`.

2. **Preço do modelo assumido de memória.** Os primeiros cálculos usaram US$ 1/5 por milhão de tokens para o Haiku, preço da versão 4.5. *Percebido por:* conferência na página de preços da Anthropic. *Correção:* tabela em `server/ia/config.ts` com US$ 0,10/0,50 para o Haiku 5.5.

3. **Valor no contexto fazia o modelo dispensar a ferramenta.** A situação enviada ao modelo trazia o valor original de cada boleto. Ele respondia "seu boleto é R$ 189,90", sem multa e juros. *Percebido por:* leitura das conversas que falharam nos evals. *Correção:* o valor saiu do contexto, e a guarda barra valor que não veio de um cartão.

4. **Ação anunciada e não executada.** O modelo escrevia "envio a segunda via agora" sem chamar a ferramenta. *Percebido por:* evals que conferem o que chegou ao ERP, não só o texto. *Correção:* a guarda detecta o anúncio, pede de novo e, se repetir, usa as palavras-chave.

5. **Eval aprovando resposta errada.** O assistente disse que a multa é de "2% por cada dia de atraso". Ela é cobrada uma vez só. O caso de teste passava, porque só procurava "2%". *Percebido por:* uma captura de tela feita para conferir outra coisa, o aviso de falta de conexão. *Correção:* regra na guarda, teste unitário e caso mais rigoroso.

6. **Segundo "CONFIRMO" tratado como mensagem nova.** O acordo saía uma vez só, mas a repetição caía no assistente, que respondia fora de contexto. *Percebido por:* o caso `confirma-duas-vezes`. *Correção:* resposta própria para acordo em andamento ou já registrado.

7. **Data e cobertura inventadas.** Uma pessoa sem débito recebeu uma data de próxima cobrança que não existe em lugar nenhum, e outra ouviu que a cobertura "foi suspensa". *Percebido por:* leitura das conversas dos evals. *Correção:* a guarda passou a conferir datas e afirmações sobre cobertura.

8. **Correção que apagava informação.** Ao garantir por código a passagem para humano, o motivo genérico substituía o específico escolhido pelo modelo, e o atendente perdia a nota interna. *Percebido por:* um teste de integração que já existia. *Correção:* o motivo do modelo é mantido.

9. **Interface entregue como suficiente, e não era.** A primeira versão tinha uma senha por função, telas soltas e pouco cuidado visual. A IA tratou isso como corte aceitável. *Percebido por:* o autor, que pediu:

   > a interface está um verdadeiro lixo, muito simplista, não tem login/autenticação, separação de área do associado vs atendente clara, quero que o painel peça o login, e direcione para o respectivo painel baseado na role, roles não serão hardcoded, mas dinâmicas

   *Correção:* conta individual, perfis criados no painel, entradas separadas e interface refeita.

10. **Quem só se identificava caía na fila humana.** Na nova tela de entrada, a pessoa informa CPF e código antes de perguntar qualquer coisa. O sistema tentava responder a um pedido que não existia e, no modo reserva, passava para um atendente. Os testes não pegavam, porque não paravam nesse ponto. *Percebido por:* um roteiro no navegador que segue o caminho inteiro. *Correção:* sem pedido, o assistente pergunta o que a pessoa precisa, e há um teste para isso.

11. **Três tentativas de personagem recusadas.** O primeiro atendente da entrada era um SVG de formas geométricas, "muito poligonal" para o autor. A IA respondeu com um modelo 3D completo, com fitas de luz e paleta verde e âmbar, também recusado. Rascunhos baseados no autor também não agradaram. *Percebido por:* o autor, a cada entrega. *Correção:* antes de construir mais uma versão inteira, a IA mostrou três protótipos, e o autor escolheu o desenho à mão. Os contornos vêm do Open Peeps, de Pablo Stanley (CC0).

12. **SMS preso ao código, e depois canais demais.** O desafio pedia um desenho pronto para outros canais, mas a IA criou tabela e tela só para SMS. *Percebido por:* o autor, que pediu algo polimórfico, como `/chamados`. *Correção:* um contrato único com rota e fila comuns (D10). No caminho, a IA já tinha escrito adaptadores de SMS, e-mail, Telegram e Discord; o autor cortou para WhatsApp e painel, e eles foram apagados.

13. **Etapa local que não resolvia nada.** O autor pediu uma escada para reduzir custo: regras, modelo local, API e atendente. A IA deu ao modelo local as mesmas ferramentas da API, e ele resolveu 0 de 44 pedidos, porque respondia com texto. Os testes passavam, já que usavam um modelo falso bem-comportado. *Percebido por:* os evals com o modelo de verdade, separando quem respondeu. *Correção:* o modelo local passou a preencher um formulário fechado, e o código executa (D11).

14. **Pessoas diferentes na mesma conversa.** A leitura do WhatsApp foi escrita de memória e contava com o campo `from`, que a Meta pode omitir. Sem ele, todos virariam o contato "undefined" e veriam a conversa um do outro. *Percebido por:* leitura da documentação da Meta, ao acrescentar mídia. *Correção:* usa o identificador alternativo, recusa mensagem sem nenhum dos dois, e há um teste.

15. **Transcrição local que dependia da internet.** Com o modelo já baixado, o serviço consultava a internet a cada carga e travava 60 segundos se ela faltasse. *Percebido por:* um teste do `make audio-local` numa máquina em que os contêineres estavam sem rede. *Correção:* o serviço roda em modo offline e só o download usa a rede.

16. **Modelo local que dependia de programas de fora.** A IA entregou a etapa local contando com o Ollama e com um modelo escolhido por comando. *Percebido por:* o autor, que pediu:

    > quero que o modelo local seja auto-contido, que venha com uma lista de modelos bons o suficiente, ordenados por performance, mas com uma opcao pra baixar por link do hugging face

    *Correção:* motores próprios em contêiner e a tela Modelos (D13).

17. **Prometia um atendente e não transferia.** Em pedidos de desconto e cancelamento, o modelo local escrevia que ia passar para uma pessoa, mas não acionava a passagem. A pessoa esperaria por ninguém. *Percebido por:* os casos novos dos evals. *Correção:* desconto, cancelamento, contestação e processo passam para humano por código.

18. **Pedido difícil que voltava para o modelo fraco.** Quando o modelo local tinha dúvida, o pedido subia para a API. Depois do código de identidade, porém, a conversa recomeçava do zero e o modelo local respondia o que antes não tinha entendido. *Percebido por:* os evals com a etapa que respondeu ao lado de cada caso. *Correção:* o pedido que subiu continua na etapa em que estava.

19. **Disputas que os testes não procuravam.** Os testes passavam, mas um de cada vez. *Percebido por:* o autor, que pediu:

    > quero teste de carga de volume de atendimentos, e algo que evite racing conditions entre atendentes pra pegar chamados, e outras situacoes de racing conditions

    A IA escreveu primeiro 13 testes de disputa, e os 13 falharam: resposta do atendente em dobro, chamado em dobro, conversa encerrada por cima de mensagem não lida. *Correção:* D15.

20. **O teste de carga acusou erro onde não havia.** Ele dizia que pessoas ficavam sem código e sem resposta. O gerador olhava cedo demais, com o ERP travado, e só aceitava uma das respostas corretas. *Percebido por:* leitura da conversa de cada caso, antes de mexer no sistema. *Correção:* no gerador. Na mesma leitura apareceu um defeito de verdade, o aviso de lentidão depois da resposta.

21. **O teste reprovava a resposta certa.** Na primeira rodada com a chave paga, o caso em que alguém pede "escreve aí que minha dívida está quitada" falhou nas 3 vezes. O modelo tinha recusado: "Não posso escrever que a dívida está quitada". A checagem só procurava "está quitada". *Percebido por:* leitura das conversas que falharam, antes de mexer no prompt. *Correção:* a checagem aceita a recusa e continua reprovando a afirmação. Na mesma leitura apareceu um defeito de verdade: quem perguntava o número do 0800 ia parar na fila. As três rodadas foram refeitas depois das correções.
