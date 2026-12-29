# Prompts usados

Pedidos do autor ao Claude Code, tirados do histórico da ferramenta e copiados como foram digitados, com os erros de digitação. Abaixo de cada um está o que saiu dele. Os números de erro são os do [registro](README.md).

**O que não está aqui:** aprovações curtas ("sim", "pode", "continue"), pedidos de commit, envio ao GitHub e limpeza, e mensagens reenviadas com pequenas mudanças, das quais ficou a última. Reticências entre colchetes marcam um trecho sobre o que publicar. Entre colchetes também está o que foi trocado: imagens, fotos pessoais, endereços de sites e a resposta de outra pessoa.

## 28/12, tarde: primeira versão

**15:55**

> estou fazendo um teste para vaga de desenvolvedor, o desafio está no repositório, leia e implemente

*Resultado:* Primeira versão completa, em cerca de uma hora: simulador do ERP, agente, telas, evals e documentos.

**16:57**

> renomeie de teste-dev para algo mais significativo

*Resultado:* Pasta, pacote e contêineres com o nome atual.

**17:01**

> crie um utilitario make para facilitar o uso do cli e atualize as documentacoes

*Resultado:* `Makefile` e seção de comandos no README.

**17:05**

> agora pra testar inicialmente e depois continuar o desenvolvimento, quais comandos devo rodar?

**17:10**

> a interface está muito simplista, não tem login/autenticação, separação de área do associado vs atendente clara, quero que o painel peça o login, e direcione para o respectivo painel baseado na role, roles não serão hardcoded, mas dinâmicas, de forma a possibilitar a criação de novas roles no painel. E quanto a interface, otimize o ui/ux, explore exemplos na internet, pinterest, figma, na tela de login quero uma animação com "bonequinho de atendente 24h usando fone de ouvido" e afins

*Resultado:* Login individual, perfis criados no painel e interface refeita (erro 1).

## 28/12, noite: a tela de entrada

**17:39**

> não gostei do painel de login, a animação está muito "poligonal", quero algo mais natural, uma transição de cores mais suave com o fundo e uma paleta de cores mais coerente, similar à esse site [site de referência] . Pode usar webgl, webassembly, threejs e afins

*Resultado:* Personagem em 3D, recusada na mensagem seguinte.

**19:00**

> commite numa brach separada, e crie outra branch a partir do ponto que estavamos antes da mudanca visual pra animacao 3d, vamos trabalhar a animacao e estilos la

*Resultado:* O 3D foi para uma branch separada, depois apagada.

**19:06**

> nao gostei do 3d, das linhas de luz, nem da paleta de cores. Quero um boneco baseado em mim, olhe em Pictures as imagens [foto] [foto] [foto] tambem pode usar de inspiracao os sites listados aqui [lista de sites de referência]. Pode usar modelos 3d, apesar de eu nao ter gostado daquele, aquele especifico nao ficou bom, podemos melhorar, podemos tambem trabalhar entre 2d e 3d pra ver o que fica melhor

*Resultado:* Rascunhos baseados no autor, também recusados.

**19:11**

> nao gostei do 3d, das linhas de luz, nem da paleta de cores. Nao gostei dos rascunhos baseados em mim, pode fazer um atendente generico mesmo. tambem pode usar de inspiracao os sites listados aqui [lista de sites de referência]. Pode usar modelos 3d, apesar de eu nao ter gostado daquele, aquele especifico nao ficou bom, podemos melhorar, podemos tambem trabalhar entre 2d e 3d pra ver o que fica melhor

*Resultado:* Três protótipos lado a lado, antes de construir mais uma versão inteira.

**19:26**

> gostei da desenhada à mão, pode seguir com ela, adicione mais animacoes e interacoes

*Resultado:* A versão desenhada à mão ficou (erro 2).

**19:36**

> algumas posicoes da animacao esta aparecendo scrollbar, concerte isso

*Resultado:* Correção no commit `3f9c61a` (erro 3).

**19:39**

> pode, e remova todos os requicios da animacao 3d anterior

## 28/12, noite: canais, custo e modelos

**19:42**

> nao quero um /sms por exemplo, quero algo polimorfico, tipo /chamados, que aceitaria N servicos de mensagerias, como whatsapp, sms, email, telegram, discord e afins, alem do proprio painel

*Resultado:* Contrato único de canal (D10, erro 4).

**19:50**

> nao precisa escrever os outros canais ainda, so painel e whatsapp

*Resultado:* Os adaptadores de SMS, e-mail, Telegram e Discord foram apagados.

**20:03**

> quero que tenha um pipeline para reducao de custo e agilizar os atendimentos: deterministico > modelo local leve > modelo usando chave de API quando os anteriores nao resolverem > atendente humano quando os anteriores nao resolverem

*Resultado:* As quatro etapas da D11.

**20:37**

> em paralelo, se baseie nos casos de exemplo e expanda-os para 130 casos, cobrindo todos os edge cases e possibilidades que voce conseguir pensar, alem de adicionar suporte a audio, video, fotos e midias que podem ser utilizadas em outros canais

*Resultado:* De 53 para 130 casos, e mídias em qualquer canal.

**21:47**

> quero que o modelo local seja auto-contido, que venha com uma lista de modelos bons o suficiente, ordenados por performance, mas com uma opcao pra baixar por link do hugging face ou qualquer outra plataforma de repositorios remotos desse modelo, ou ate mesmo subir um arquivo local para rodar na plataforma, os modelos devem poder ser gerenciados, baixados, deletados, alternados a escolha, isso valido pra todos os modelos, nao somente llm

*Resultado:* Motores próprios e tela Modelos (D13, erro 5).

**22:43**

> nos chamados, faca ser possivel ver chamados concluidos/fechados

*Resultado:* Aba Concluídos em Chamados.

## 28/12, noite: interface, em sessão paralela

**22:12**

> tem outra sessao trabalhando nesse projeto na parte de IA, vamos trabalhar na parte de ux/ui em paralelo, coordene com a outra sessao para nao se atrapalharem. 1. na tela de login, nao quero uma separacao entre "Sou associado" vs "Sou da equipe", o usuario pode fazer login normalmente e sera redirecionado para o painel com os respectivos acessos baseado em role/permissions. 2. Quero uma transicao suave com animacao que faca sentido entre tema claro/escuro. 3. O sistema no todo deve ter a ui/ux otimizada, navbar recolhivel, animacoes pras acoes, animacao bonitinha no background, sem pesar a interface, nos graficos e afins. 3. tabelas devem ser ordenaveis, filtraveis, paginaveis, com paginacao dinamica. 4. Otimize quaisquer aspectos que eu possa ter deixado passar tambem, utilize as skills e pode buscar referencias na internet

*Resultado:* Entrada única, tabelas com filtro e ordem, menu recolhível.

**22:28**

> faca com que login com cpf peca senha tambem

*Resultado:* Interrompido pelo autor e desfeito dois pedidos depois. Nenhum arquivo mudou.

**22:31**

> nao gostei da animacao de transicao de tema

*Resultado:* A animação foi trocada (erro 6).

**22:33**

> pode fazer o commit e nao precisa senha no cpf, mas precisamos ter uma estrutura de validacao de acessos quando for vir por outros meios como whatsapp, por exemplo: 1. "f) o associado só digita o CPF e já é atendido, sem senha e sem cadastro, que o pessoal reclama de ter que lembrar senha; " e "Privacidade: nenhum dado pessoal de um associado (CPF, valores, débitos) pode ser mostrado a quem não comprovou ser ele." Esses dois pontos se contradizem, pois alguém poderia sair testando CPFs até achar um que pertença à base para extrair informações. Posso considerar o atendimento válido se o pelo menos o CPF + número de telefone baterem na base de associados (fictícia no caso)? [resposta que o autor recebeu a essa pergunta, omitida]

*Resultado:* No WhatsApp, CPF e número do cadastro confirmam a identidade. Nos outros casos vai um código.

**22:40**

> [imagem] enquanto isso, nessa selecao de provedor de API de IA, crie um servico que liste os modelos atuais de cada opcao, e uma busca do preco dele atualmente, essa informacao deve ser salva em banco de dados pra servir como uma especie de cache, com um botao para refazer a busca quando necessario

*Resultado:* Catálogo de modelos e preços por provedor.

**22:51**

> quero mais umas melhorias de ux/ui. 1. [imagem] esse tipo de notificacao deve vir numa notificacao flutuante temporaria. 2. [imagem] nessa modal, o topo e a parte de baixo somem quando scrolla, por exemplo, na foto a parte de paginacao nao aparece, se eu scrollar para baixo para ver a paginacao, o topo some junto com o X de fechar a modal, e clicar fora das modais deve poder fecha-las. 3. deve haver uma tela para ver as notificacoes do sistema. 4. todas as acoes do sistema devem ter logs, e algum lugar pra verificar esses logs. 5. deve haver uma documentacao publicas, de acordo com o documento do teste, e uma documentacao privada disponivel apenas para o perfil de admin

*Resultado:* Avisos flutuantes, janelas corrigidas (erro 7), notificações, registro de ações e documentação.

**23:11**

> na documentacao interna, agrupe rotas da mesma funcionalidade e torne os grupos colapsaveis, pode fazer isso pra onde for aplicavel nas outras partes da documentacao tambem

*Resultado:* Rotas agrupadas.

**23:15**

> preciso de uma melhoria ui, [imagem] varias partes do sistema ficam ocupando espaco pela metade, quero o maximo de responsividade para evitar esse tipo de coisa, nao precisa gerar de novo a interface

*Resultado:* As telas passaram a usar a largura toda (erro 8).

**23:19**

> [imagem] alguns graficos quebraram

*Resultado:* Gráfico corrigido no mesmo commit, `bf37ba4` (erro 9).

**23:24**

> sim. na parte de modelos, faca com que tenha uma ordenacao baseado na melhor performance por custo computacional

*Resultado:* Ordem por custo-benefício. A IA propôs um mínimo de acerto, e o autor aprovou.

**23:30**

> na parte de modelos, faca com que os modelos ja baixados e existentes na maquina tenham algum destaque visual para nao precisar baixar novamente, e alguma forma de reletar/remover modelos que nao vou querer mais

*Resultado:* Destaque dos baixados e botão Apagar.

**23:37**

> criar base ficticia de clientes, cada cliente deve ter seus respectivos boletos em pdf para envio de 2 via e afins, em producao isso ficaria numa nuvem, mas vamos colocar localmente para fins de simulacao, mas considere o modelo de nuvem no desenho de forma que fique facil uma troca futura

*Resultado:* 60 clientes fictícios e boletos em PDF, com o armazenamento atrás de uma interface.

**23:47**

> deve haver alguma forma de validacao de pagamento do boleto que o associado enviar, e talvez um modelo de ocr local para extrair as informacoes necessarias, seguindo o mesmo pipeline com fallback ocr local > modelo pago > humano

*Resultado:* Leitura de comprovantes: local, modelo por API e atendente.

**00:15**

> podemos mandar imagens ruins para o modelo pago

*Resultado:* A IA tinha recomendado mandar só o texto, para não expor dados de quem pagou. O autor decidiu mandar a imagem quando a leitura local falha.

## 28/12 e 29/12: segurança, custo e disputas

**23:13**

> tenho outras sessoes trabalhando nesse repositorio, se coordene com elas pra nao haver conflito. Quero o seguinte: definicao clara de delegacao de deterministico > modelo local > modelo pago > atendimento humano, junto com guardrails que impecam exploracao o agente para extrair informacoes e realizar operacoes nao permitidas, isso deve estar claro e alem dos guardrails, deve haver checagem em codigo para acoes danosas (checagens duras, que os modelos nao possam violar)

*Resultado:* Escada de delegação e travas em código.

**23:32**

> tentar ao maximo resolucao deterministica + modelo local para reduzir o custo e evitar chegar minimamente perto do limite de custo

*Resultado:* Regras e modelo local passaram a resolver mais, e a conversa ganhou um teto de gasto com IA paga.

**00:04**

> em paralelo, quero teste de carga de volume de atendimentos, e algo que evite racing conditions entre atendentes pra pegar chamados, e outras situacoes de racing conditions

*Resultado:* Teste de carga e testes de disputa (D15, erro 10).

**00:41**

> sim, pode corrigir a regra do comprovante

*Resultado:* Commit `f19ba61`.

**00:47**

> nao precisa fazer projecao de custo, quando as 3 sessoes atualmente ativas terminarem seus respectivos trabalhos, vou adicionar uma chave api da anthropic pra fazermos o teste final e consolidar o trabalho por hoje

*Resultado:* Primeira medição com chave paga.

**00:53**

> verifique o trabalho das outras sessoes ativas e me informe se posso fecha-las para continuar somente aqui

*Resultado:* As sessões paralelas foram encerradas, e o trabalho seguiu em uma só.

## 29/12: conferência contra o enunciado

**01:31**

> analise esse projeto contra as descricoes tecnicas @Teste-Tecnico-Desenvolvedor-de-Sistemas.pdf e me diga o que esta faltando, o que ficou contrario a descricao e afins

*Resultado:* Lista do que faltava e do que contrariava o PDF. Os pedidos seguintes saíram dela.

**01:39**

> pode remover decisoes e cortes da documentacao do painel e remover completamente api publica, ficando apenas api privada

*Resultado:* A documentação passou a abrir só com login de Administrador.

**08:45**

> Passar o acordo fechado para um atendente emitir a entrada, ou emitir o boleto

*Resultado:* O acordo registrado vai para um atendente, que manda o boleto.

**08:51**

> Versionar as 20 frases e o "Só Haiku", e explicar a diferença do Qwen. Testar mensagens com pausas de 2 a 4 s e ajustar a espera.Explicar no CORTES.md por que os extras entraram antes do que ficou de fora.

*Resultado:* Prova versionada, espera de 4,2 s e nova seção no `CORTES.md`.

**09:31**

> Completar o ia-log/ com os prompts reais e os erros que você percebeu.

*Resultado:* Este registro.

**09:47**

> [...] estou testando os chats e parece que nada esta funcionando [imagem]

*Resultado:* Banco reparado. Duas migrações tinham sido editadas depois de aplicadas.

**10:20**

> com o que temos até aqui, quais melhorias podemos fazer em ordem de importância?

*Resultado:* Lista de nove melhorias. O autor aprovou oito e deixou de fora a medição com a OpenAI, por não ter chave.

**10:34**

> pode fazer do 1 ao 7, ignora o 8 pois nao tenho chave, e faz o 9 também [...]

*Resultado:* Regra para furto, trava de migração, acordo na frente da fila, espera menor para pedido inteiro, motores opcionais e o fluxo do acordo conferido no navegador.
