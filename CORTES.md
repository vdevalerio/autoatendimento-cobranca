# O que ficou de fora

Em ordem de prioridade. O risco é o de ir para produção assim.

| # | Corte | Risco em produção | O que faria |
|---|---|---|---|
| 1 | **Teste com associados de verdade.** O Claude Haiku 5.5 foi medido com 134 casos escritos por nós. O GPT-6 Luna está pronto para uso, mas não foi medido | Pessoas escrevem de um jeito que não previmos, e o acerto real pode ser menor que o dos evals. Sem um segundo modelo medido, a queda do provedor leva mais gente para a fila | Abrir para uma parte pequena dos associados, ler as conversas que falharem, transformar cada uma em caso e medir o segundo modelo |
| 2 | **Código de identidade por canal real.** Na demonstração ele aparece em `/simulador`; fora dela, sai pelo WhatsApp, sem teste com conta real | Com `MODO_DEMO=true` em produção, qualquer pessoa leria o código e passaria pela identidade | Aprovar na Meta um modelo de mensagem para o código, já que texto livre só chega a quem escreveu nas últimas 24 horas. Alerta de falha de entrega e demo desligada no ambiente |
| 3 | **Celular desatualizado no cadastro.** Quem trocou de número só tem o atendente | Mais gente na fila, e pressão para o atendente "dar um jeito" na identidade | Roteiro de prova de identidade para o atendente e atualização cadastral |
| 4 | **Login da empresa e registro de leitura.** Cada pessoa tem conta e perfil próprios, mas a senha é só daqui, sem segundo fator, o limite de tentativas é por IP e o painel registra ações, mas não leituras: abrir uma conversa não deixa linha. O registro e as notificações não têm prazo para serem apagados, e quem acessa o banco direto pode alterá-los | Senha roubada entra sem outra barreira, quem alterna de IP pode tentar muitas senhas, e não dá para saber quem consultou um dado | SSO com segundo fator e registro de quem abriu cada conversa |
| 5 | **Acordos feitos fora do chat.** O ERP não tem consulta de acordos | Pode sair um segundo acordo, contra a política. Hoje a pessoa declara que não tem outro | Pedir ao fornecedor `GET /acordos` e uma chave de idempotência no `POST` |
| 6 | **Emissão automática dos boletos da entrada e das parcelas.** O ERP devolve o acordo, sem linha digitável. O acordo fechado vai para um atendente, que manda o boleto na conversa | A entrada vence no dia da confirmação. A proposta avisa isso, e o acordo passa na frente da fila, mas quem confirma à noite ainda pode receber o boleto depois do vencimento | Definir com o financeiro como esses boletos são emitidos e se a entrada pode vencer no dia útil seguinte |
| 7 | **Prazo de guarda e exclusão (LGPD).** Mensagens, fotos, áudios e vídeos ficam no banco para sempre. Áudio sem transcrição pode conter um CPF falado | Acúmulo de dado pessoal sem necessidade | Apagar anexos em 90 dias e anonimizar conversas antigas |
| 8 | **Alertas.** Há log estruturado e métricas no painel, e a tela Notificações junta as falhas, mas ninguém é avisado fora do painel | ERP ou IA fora do ar só seria notado por reclamação | Alerta para disjuntor aberto, erro de IA, fila parada e custo do dia |
| 9 | **Antivírus nos anexos.** Só conferimos tipo e tamanho | Arquivo malicioso pode chegar ao atendente | Verificação antes de liberar o arquivo |
| 10 | **Teste de carga com modelo e com várias instâncias.** O `make carga` mede uma instância, na etapa de regras, com o ERP simulado (D7) | O limite do modelo local, da cota da API ou do ERP real só apareceria no pico | Repetir com o modelo ligado, duas instâncias e o ERP de homologação |
| 11 | **Áudios e comprovantes de verdade.** A transcrição foi medida com leituras gravadas em ambiente limpo, e a leitura de comprovantes, só com imagens geradas por nós. Vídeo não é lido | Pessoa com sotaque ou ruído repete ou escreve. Foto torta ou amassada vai para o atendente ou para o modelo por API, com os dados de quem pagou à vista | Medir com áudios e fotos reais de associados, com consentimento, e comparar o local com a API |
| 12 | **Outros canais.** Existem site, WhatsApp e painel. SMS, e-mail, Telegram e Discord não foram escritos. O formato do WhatsApp segue a documentação, mas nunca foi usado com uma conta real, e por ele a equipe não inicia conversa | Alguma diferença só apareceria no primeiro uso | Teste com um número da Meta e um adaptador por serviço no contrato da D10 |
| 13 | **Tela para editar o texto de conhecimento.** Mudar a política exige alterar o arquivo e publicar | Demora para refletir mudança de regra | Tela com revisão e evals rodando antes de publicar |
| 14 | **Modelo local de repositório fechado.** A tela não guarda chave do Hugging Face | Quem quiser um modelo que exige login precisa baixar no navegador e enviar o arquivo | Campo de chave por repositório, cifrado como a chave da IA |

## Por que entraram extras antes destes cortes

O projeto tem coisas que o desafio não pediu: perfis de acesso, WhatsApp, áudio e vídeo, leitura de comprovante, catálogo de modelos locais, notificações e uma interface refeita. Parte desta lista ficou de fora enquanto elas entravam.

**A ordem foi esta, pelo histórico do git.** Regras, ERP, agente, fila, painel, 53 evals e documentos ficaram prontos em 28/12, das 16h01 às 16h53. Os extras entraram das 17h03 à 0h41. A primeira medição com chave paga saiu à 1h24 do dia 29.

**O que não dava para trocar.** Os cortes 1, 2, 5, 6 e 12, quase todo o 11 e parte do 4 e do 10 dependem de quem não está aqui: associados, conta aprovada na Meta, fornecedor do ERP, financeiro, login da empresa. Mais horas de código não os resolveriam.

**O que se justifica pelo enunciado.**
- *Áudio e comprovante:* aparecem nas conversas do anexo D. Sem eles, esses pedidos iriam todos para a fila.
- *Contrato de canais:* o desafio pede que outros canais possam entrar depois. O adaptador do WhatsApp serviu para testar o contrato.
- *Regras e modelo local antes da API:* baixaram o custo de R$ 0,0016 para R$ 0,0005 por conversa e mantêm parte do atendimento se o provedor cair.
- *Login por pessoa:* o painel mostra dívida e telefone. Uma senha única não diria quem fez o quê.

**O que foi escolha discutível.** Notificações, catálogo com nove modelos locais, atendente desenhada e tabelas com filtros melhoram a demonstração, não a segurança de ir para produção. No mesmo tempo caberiam o prazo de exclusão de dados (7), um alerta simples (8) e o registro de leitura (parte do 4). O custo já estava dentro do limite só com o Haiku, então o catálogo não era necessário para cumpri-lo.

**O que eu faria diferente.** Mediria com a chave paga logo depois dos primeiros evals, e não por último: só ela mostra como o modelo escolhido erra. Depois faria 7, 8 e o registro de leitura, e só então os extras. Antes de abrir ao público, a ordem é a da tabela, com 2, 7 e 8 obrigatórios.
