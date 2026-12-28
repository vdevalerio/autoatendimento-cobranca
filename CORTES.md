# O que ficou de fora

Em ordem de prioridade. O risco é o de ir para produção assim.

| # | Corte | Risco em produção | O que faria |
|---|---|---|---|
| 1 | **Medição com Claude Haiku 5.5 ou GPT-6 Luna.** Só houve modelo local, sem chave paga | Não sabemos a taxa de acerto real do modelo recomendado. Bloqueia a ida para produção | Rodar os evals 3 vezes em cada um e comparar com o critério da D6 |
| 2 | **Código de identidade por canal real.** Na demonstração ele aparece em `/simulador`; fora dela, sai pelo WhatsApp, sem teste com conta real | Com `MODO_DEMO=true` em produção, qualquer pessoa leria o código e passaria pela identidade | Aprovar na Meta um modelo de mensagem para o código, já que texto livre só chega a quem escreveu nas últimas 24 horas. Alerta de falha de entrega e demo desligada no ambiente |
| 3 | **Celular desatualizado no cadastro.** Quem trocou de número só tem o atendente | Mais gente na fila, e pressão para o atendente "dar um jeito" na identidade | Roteiro de prova de identidade para o atendente e atualização cadastral |
| 4 | **Login da empresa e registro de leitura.** Cada pessoa tem conta e perfil próprios, mas a senha é só daqui, sem segundo fator, o limite de tentativas é por IP e o painel não registra quem apenas abriu uma conversa | Senha roubada entra sem outra barreira, quem alterna de IP pode tentar muitas senhas, e não dá para saber quem consultou um dado | SSO com segundo fator e registro de quem abriu cada conversa |
| 5 | **Acordos feitos fora do chat.** O ERP não tem consulta de acordos | Pode sair um segundo acordo, contra a política. Hoje a pessoa declara que não tem outro | Pedir ao fornecedor `GET /acordos` e uma chave de idempotência no `POST` |
| 6 | **Boletos da entrada e das parcelas.** O ERP devolve o acordo, sem linha digitável | A pessoa fecha o acordo e depende de outro canal para pagar a entrada | Definir com o financeiro como esses boletos são emitidos |
| 7 | **Prazo de guarda e exclusão (LGPD).** Mensagens e anexos ficam para sempre | Acúmulo de dado pessoal sem necessidade | Apagar anexos em 90 dias e anonimizar conversas antigas |
| 8 | **Alertas.** Há log estruturado e métricas no painel, mas ninguém é avisado | ERP ou IA fora do ar só seria notado por reclamação | Alerta para disjuntor aberto, erro de IA, fila parada e custo do dia |
| 9 | **Antivírus nos anexos.** Só conferimos tipo e tamanho | Arquivo malicioso pode chegar ao atendente | Verificação antes de liberar o arquivo |
| 10 | **Teste de carga.** Os gargalos na D7 são cálculo | O primeiro pico pode revelar um limite não previsto | Simular 5 vezes o pico contra o simulador |
| 11 | **Áudio e leitura de comprovante.** O assistente pede texto; imagem vai para o atendente | Mais trabalho manual, sem risco de erro | Transcrição de áudio primeiro, porque o anexo D mostra que é comum |
| 12 | **Outros canais.** Existem site, WhatsApp e painel. SMS, e-mail, Telegram e Discord não foram escritos. Pelo WhatsApp, arquivo e áudio não são baixados e a equipe não inicia conversa | Comprovante enviado pelo WhatsApp não chega ao atendente | Um adaptador por serviço no contrato da D10 e download de anexos |
| 13 | **Tela para editar o texto de conhecimento.** Mudar a política exige alterar o arquivo e publicar | Demora para refletir mudança de regra | Tela com revisão e evals rodando antes de publicar |
