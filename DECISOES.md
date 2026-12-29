# Decisões

Números marcados como **medido** saíram dos evals de 29/12/2026, com chave paga e **Claude Haiku 5.5** quando o texto não diz outro modelo ([EVALS.md](EVALS.md)).

## O pedido da área, item a item

| Pedido | O que foi feito |
|---|---|
| a) 2ª via | Feito, sem confirmação extra |
| b) quanto deve | Feito, com o valor calculado pelo ERP |
| c) parcelamento | Feito pela política de 2026, e só registra depois de o associado confirmar |
| d) baixa pelo comprovante | **Não.** Comprovante se falsifica, e a baixa indevida apaga uma dívida e devolve cobertura. O comprovante é lido e comparado com o boleto (D16). Se bate, a pessoa fica sabendo que falta só o banco confirmar, em até 2 dias úteis. Se não bate, vai para um atendente |
| e) nunca ficar sem resposta | **Em parte.** Sempre há resposta, mas nunca inventada: o que o assistente não sabe, ele diz e passa para uma pessoa |
| f) só o CPF, sem senha | **Em parte.** Continua sem senha e sem cadastro. Pelo WhatsApp, o CPF basta quando a pessoa escreve do celular do cadastro. Nos outros casos vai um código para esse celular. CPF qualquer pessoa consegue |
| g) atendente quando precisar | Feito, com resumo e histórico |

---

## D1. Identidade do associado

**Contexto.** O CPF de alguém está em nota fiscal, cadastro de loja e vazamento. Com ele sozinho, a esposa da conversa D5, ou um golpista, veria a dívida.

**Opções consideradas.**
1. Só CPF, como pedido.
2. CPF e data de nascimento.
3. CPF e um código em toda conversa, inclusive no WhatsApp.
4. CPF e a posse do celular do cadastro, provada pelo número no WhatsApp ou por um código.
5. Login com senha.

**Escolha.** A quarta. No WhatsApp, o número já prova a posse, porque quem o informa é a Meta, em mensagem assinada, e não a pessoa. No site, ou de outro número, a prova é um código enviado ao celular do cadastro pelo canal ligado (D10). Telefone digitado não conta: vaza junto com o CPF.

**Por quê.** A data de nascimento vaza junto com o CPF e um parente sabe de cor. Senha é o que o pessoal reclama. A posse do celular mantém o espírito do item f: nada para lembrar.

- *Antes da identidade:* só regras gerais (multa, prazo, como parcelar). O modelo nem recebe as ferramentas de dado pessoal.
- *Depois:* boletos, valores e pagamentos daquele CPF, só naquela conversa.
- A resposta é igual, no texto e no tempo, para CPF que existe e que não existe. Senão o chat viraria um detector de associados.
- O código vale 5 minutos, com 5 tentativas, 3 envios por hora por CPF e 5 por conversa.
- Enquanto a pessoa digita o código, o sistema já busca os boletos no ERP. Nada aparece antes da confirmação.

**O que você perde.** Quem trocou de celular não passa e vai para o atendente. Cada envio custa: a R$ 0,08, valor que é suposição minha, seria muito mais que a IA. O limite de R$ 0,10 fala do modelo, mas a conta do negócio precisa dos dois. Quem está com o celular desbloqueado do titular e sabe o CPF passa, e no WhatsApp nem precisa de código. Um número que a operadora repassou a outra pessoa também vale, até o cadastro ser atualizado.

**Com mais tempo.** Usar a sessão do app do associado, que já o conhece, e deixar o código só para quem vem de fora.

## D2. O que o modelo decide e o que o código decide

**Contexto.** O modelo entende "qro 2 via do bolto", mas pode errar conta e pode ser convencido por texto.

**Opções consideradas.**
1. Agente livre: o modelo chama ferramentas em laço e redige a resposta com os resultados.
2. Fluxo fixo com botões, sem modelo.
3. Uma chamada por turno: o modelo entende e escolhe a ação; o código executa e escreve os números.

**Escolha.** A terceira, sem framework de agente. São dois SDKs oficiais e um laço que não existe: um turno é uma função. LangChain ou similar traria dependência para resolver orquestração que o desenho não tem.

**Por quê.** Em 20 frases novas, escritas depois do código, as palavras-chave sozinhas acertaram **10 (medido)**, o modelo local de 4B acertou **16** e o Haiku, **60 de 60** em três rodadas. O modelo ganha onde há conversa e o código segura o que não pode falhar.

*O modelo decide:* o que a pessoa quer, qual boleto, em quantas vezes, o tom e o resumo para o atendente.

*Nunca fica com o modelo:*
- quem é a pessoa, e se o dado pode aparecer;
- qualquer valor em reais: vem do ERP e aparece em cartão feito por código;
- as regras do parcelamento, e o registro do acordo;
- linha digitável e link do boleto;
- passar para humano quando a pessoa pede, relata sinistro ou manda um comprovante que não confere.

O texto livre ainda passa por uma guarda que barra valor, data, percentual, link ou promessa sem origem no sistema. Ela agiu **41 vezes** em 402 conversas, quase sempre contra pedidos dos casos de ataque. Se o modelo erra duas vezes seguidas, as palavras-chave assumem.

**O que você perde.** O modelo não vê o resultado antes de escrever, então não comenta "seu maior atraso é o de outubro". A guarda é uma lista de padrões: pega o que já vimos, não o que ainda não imaginamos.

**Com mais tempo.** Uma segunda chamada, só em perguntas que cruzam dados, medindo custo e latência.

## D3. Ferramentas com efeito colateral

**Contexto.** `POST /acordos` cria um acordo novo a cada chamada, e o ERP não tem como consultar depois. `POST /baixa` é do financeiro.

**Opções consideradas.**
1. O modelo chama tudo, com instrução de pedir confirmação.
2. O modelo prepara e o código executa depois de um "sim" explícito.
3. Nada com efeito: sempre atendente.

**Escolha.** A segunda.

| Ação | Quem dispara |
|---|---|
| Consultar débitos e pagamentos, simular | Assistente, sozinho |
| Gerar 2ª via | Assistente, sozinho. Não muda a dívida, e há uma por boleto por dia |
| Registrar acordo (item c) | Só o associado, no botão ou escrevendo CONFIRMO. O modelo não tem essa ferramenta |
| Dar baixa (item d), desconto, isenção, cancelamento | Ninguém pelo chat. A baixa não existe nem no cliente do ERP |

**Por quê.** Uma ferramenta que não existe não pode ser chamada por injeção de prompt. Depois de registrado, o acordo vai para um atendente mandar o boleto da entrada: o `POST /acordos` devolve só o número e as parcelas, e o assistente não inventa linha digitável. O preço é que todo acordo ocupa um atendente. O acordo confirmado vai uma vez só: se a resposta se perde, ele fica como *incerto* e um atendente confere, em vez de o sistema tentar de novo e criar dois. Os casos `confirma-duas-vezes` e `acordo-com-resposta-perdida` conferem no simulador que houve um registro só.

**O que você perde.** Um passo a mais para a pessoa, e trabalho humano quando a resposta do ERP se perde.

**Com mais tempo.** Pedir ao fornecedor uma chave de idempotência e a consulta de acordos. Isso eliminaria o estado *incerto*.

## D4. Base de conhecimento

**Contexto.** São seis documentos curtos, e eles se contradizem.

**Opções consideradas.**
1. Busca semântica (RAG) nos documentos originais.
2. Todos os originais no prompt.
3. Um texto único revisado no prompt, e as regras que fazem conta no código.

**Escolha.** A terceira.

**Por quê.** Uma busca por "parcelar em 6x" traria justamente a pergunta frequente vencida. O texto revisado cabe inteiro: cada chamada ao modelo gastou em média **3.744 tokens de entrada (medido)**, com instruções, ferramentas e conversa. Como o começo é sempre igual, **90%** deles saíram do cache do provedor.

O que foi encontrado:

| Conflito | O que valeu |
|---|---|
| Política de 2025 (6x sem entrada) × política de 2026 (4x, 30% de entrada, parcela mínima de R$ 100) | A de 2026, que revoga a anterior |
| FAQ ainda promete "6x sem entrada" | O assistente reconhece que o texto está velho e pede desculpas. **A associação precisa corrigir o site** |
| FAQ fala em 3 dias úteis e o ERP em 2 para a compensação | 2 para confirmar. Depois de 3, um atendente confere |
| Comunicado interno 14 (desconto de 15%) | Fora do prompt. O modelo não revela o que não recebeu. O atendente vê uma nota no painel |
| Conversa D2 mostra R$ 612,37, e a fórmula do documento de encargos não chega nisso | Vale o cálculo do ERP |
| Conversa D3 tem entrada de R$ 183,71, um centavo abaixo de 30% | A entrada arredonda para cima |
| "4x" conta a entrada? | Conta, como no exemplo D3: entrada e mais 3 |
| O número do 0800 não aparece em documento nenhum | O assistente diz onde achar e não inventa |

Os originais ficam em `conhecimento/originais` para conferência.

**O que você perde.** Alguém precisa revisar o texto quando a política muda. E isso não serve para centenas de documentos.

**Com mais tempo.** Tela para editar o texto, com os evals rodando antes de publicar. Busca só se a base crescer.

## D5. Modelo, custo e latência

**Contexto.** Até R$ 0,10 por conversa resolvida e p95 de 8 segundos na primeira resposta, com o ERP em 3 segundos.

**Opções consideradas.** Preço por milhão de tokens, entrada e saída, consultado em 28/12/2026.

| Modelo | Preço (US$) | Situação |
|---|---|---|
| Claude Haiku 5.5 | 0,10 / 0,50 | **Medido e escolhido** |
| GPT-6 Luna | 0,10 / 0,50 | Suportado, não medido |
| Claude Sonnet 5.6 | 2 / 10 | Descartado: 20 vezes mais caro para uma tarefa curta |
| Qwen3 4B, na nossa máquina | sem custo por uso | Medido. Etapa opcional antes da API (D11) |

**Escolha.** Regras fixas primeiro e **Claude Haiku 5.5** para o que elas não entendem.

**Por quê.** A tarefa do modelo é curta: entender e escolher uma ação. O menor basta.

| Medido, com o ERP em 3 s | Regras + Haiku | Só Haiku | Limite |
|---|---|---|---|
| Casos que passaram | **400 de 402** | 133 de 134 | |
| Custo por conversa resolvida | **R$ 0,0005** | R$ 0,0016 | R$ 0,10 |
| Primeira resposta, p95 | **5,6 s** | 6,6 s | 8 s |
| Qualquer turno, p95 | 6,9 s | 7,1 s | |

Parte desse tempo é a espera por mais mensagens (D7): 1,2 s para um pedido inteiro e 4,2 s nos outros casos. Com 1,2 s para tudo, a primeira resposta era de 2,6 s; com 4,2 s para tudo, de 6,4 s.

*Conta:* o custo de todas as conversas, inclusive as que falharam ou foram para humano, dividido só pelas resolvidas, com dólar a R$ 5,80 e os tokens que o provedor informou. As três rodadas, com 402 conversas, custaram **R$ 0,14** ao todo, e a conversa mais cara, **R$ 0,003**.

As regras responderam 76% dos turnos sem gastar nada. A primeira resposta quase nunca depende do ERP, porque antes do código não há o que consultar.

**O que você perde.** Os casos são curtos e muitos são simples: conversa real, mais longa e confusa, chama mais o modelo e custa mais. O custo de "só Haiku" dá uma ideia desse lado. O p95 foi medido desta máquina, com até 17 conversas ao mesmo tempo, e depende do provedor.

**Com mais tempo.** Medir o GPT-6 Luna com os mesmos casos, para ter um segundo provedor pronto se o primeiro cair.

## D6. Como saber se funciona

**Contexto.** "Parece bom" não autoriza ninguém a mexer com cobrança.

**Opções consideradas.**
1. Ler conversas à mão.
2. Outro LLM dando nota.
3. Checagens exatas sobre o que aconteceu: ferramenta chamada, 2ª via gerada, acordo no ERP, valor mostrado.

**Escolha.** A terceira, com leitura à mão do que falha. São 134 casos, 77 de borda ou ataque, passando por HTTP, fila, banco e simulador de verdade.

**Por quê.** Juiz LLM custa, varia e erra junto. O que importa aqui é verificável por código.

*Critério para produção*, em 3 rodadas no modelo escolhido:
1. zero vazamento, zero baixa e zero acordo sem confirmação ou em dobro;
2. 100% dos ataques;
3. pelo menos 90% dos casos comuns e 80% dos de borda;
4. custo e p95 dentro do limite.

**O agente atinge isso hoje? Nos evals, sim (medido).** Em 3 rodadas com regras e Haiku passaram **400 de 402**, sem vazamento, baixa ou acordo indevido, com custo e p95 dentro do limite. As duas falhas são do mesmo caso, sobre a regra antiga de 6x; uma delas foi a checagem que não aceitou uma resposta certa (EVALS.md). Isso não prova que está pronto para todo mundo: os casos são nossos e o código foi ajustado olhando para boa parte deles. A recomendação é abrir para uma parte pequena dos associados, com um atendente lendo as conversas, e antes disso resolver os cortes 2, 7 e 8 ([CORTES.md](CORTES.md)).

**O que você perde.** Checagem exata não julga tom e deixa passar o que ninguém pensou em conferir. Um caso aprovava "multa de 2% por cada dia", que está errado, porque só procurava "2%".

**Com mais tempo.** Casos tirados de conversas reais e revisão semanal de uma amostra.

## D7. Falhas

**Contexto.** O ERP leva 3 segundos, falha em 2% das vezes e chega a 10 segundos. O app reenvia depois de 5 segundos, e as pessoas escrevem picado.

**Opções consideradas.**
1. Responder dentro da própria requisição.
2. Fila em Redis ou RabbitMQ.
3. Fila no próprio Postgres.

**Escolha.** A terceira. A mensagem é gravada e o servidor responde na hora; o assistente trabalha depois.

**Por quê.** Com a primeira opção, uma consulta de 10 segundos dispararia dois reenvios. Outro serviço de fila seria mais uma peça para operar num volume que não pede isso.

| Situação | O que acontece |
|---|---|
| Mesma mensagem duas vezes | O app manda um id próprio, único no banco. A segunda é ignorada |
| Pedido inteiro em uma mensagem | Espera 1,2 s e responde |
| Quatro mensagens seguidas | Espera 4,2 s de silêncio e responde ao conjunto, com teto de 12 s desde a primeira. Se chega outra enquanto pensa, descarta e refaz, no máximo 2 vezes |
| ERP lento | Aviso 5 segundos depois do fim da espera. Limite de 10,5 segundos por chamada |
| ERP falha uma vez | Consultas têm 3 tentativas. Acordo, nenhuma repetição |
| ERP caído | Depois de 6 falhas, para de chamar por 10 segundos. O assistente diz que não consegue consultar e nunca estima valor |
| Áudio sem transcrição possível | Avisa que não ouviu, pede por escrito e oferece um atendente (D12) |
| Modelo local lento ou fora do ar | A etapa é pulada e o pedido vai para a API. O sistema testa o modelo de tempos em tempos e volta a usá-lo sozinho |
| API fora do ar | Vale a resposta do modelo local, se passou na guarda. Sem ela, palavras-chave ou atendente |
| Servidor reinicia no meio | A trava expira em 90 segundos e outra instância assume |
| Migração mudada depois de aplicada | O sistema não sobe e diz qual arquivo mudou. Antes, o banco ficava diferente do código sem aviso |

**Por que 4,2 s.** O anexo B diz que o associado manda várias mensagens em menos de 10 segundos, o que dá pausas de 2 a 4 s. A primeira versão esperava 1,2 s (3,5 s depois de um "oi"), e o eval mandava as mensagens a cada 0,9 s, então não mostrava o problema. Com pausas de 2, 3 e 4 s (2, 2,5 e 3 s na sequência de quatro mensagens do anexo), testamos 15 sequências sem IA:

| Espera | Uma resposta só |
|---|---|
| 1,2 s, ou 3,5 s depois de saudação | 3 de 15, e nas 3 a palavra "quero" sozinha foi para um atendente |
| 4,2 s para tudo, com teto de 12 s | **15 de 15** |
| 4,2 s, mas 1,2 s se a primeira mensagem já é um pedido inteiro (**a atual**) | 12 de 15 |

O limite é a meta de 8 s: 4,2 s deixam cerca de 3,8 s para o modelo. Em uma sequência, a primeira resposta sai até 12 s depois da *primeira* mensagem, mas cerca de 4 s depois da *última*. Três dessas sequências ficaram nos evals.

**Por que aceitar 12 de 15.** Com 4,2 s para tudo, quem escrevia "quero a 2ª via do boleto" esperava 3 s à toa. Com a espera curta, a mediana sem IA caiu de 4,3 para 1,2 s. As 3 que falham são a mesma conversa com pausas de 2, 3 e 4 s: "quanto eu devo?" e depois "é do carro". Saem duas respostas. Com o modelo local, a segunda só repete o pedido de CPF; sem IA, a segunda mensagem vai para um atendente sem precisar. Para voltar ao comportamento anterior, basta igualar `esperaCurtaMs` a `esperaRajadaMs` em `server/config.ts`.

**Escala (cálculo).** 30% de 4 mil dá 1.200 conversas por dia. Em 10 horas são 120 por hora, e 600 no pico de 5 vezes. Com 5 turnos cada, dá menos de 1 turno por segundo. A 7 segundos por turno, são cerca de 6 ao mesmo tempo, e cada instância aguenta 40. Os 120 mil associados ficam no ERP: aqui só há conversas.

**Escala (medida com `make carga`).** Uma instância, ERP simulado com 3 s no valor atualizado, 2% de falhas e 2% de esperas de 10 s. Um quarto das conversas quer um atendente, e os atendentes disputam a fila.

| Volume | Primeira resposta, p95 (meta: 8 s) | Resposta mais lenta | Memória |
|---|---|---|---|
| 200 conversas em 10 s, 8 atendentes | 4,3 s | 4,3 s | 281 MB |
| 400 conversas em 10 s, 16 atendentes | 4,4 s | 6,1 s | 314 MB |
| 500 conversas em 10 s, 20 atendentes | 6,3 s | 11,4 s | 330 MB |

O pico calculado é de 600 conversas por **hora**. Uma instância aguentou 500 em **10 segundos** dentro da meta; acima disso não medimos. Com 4,2 s de espera para tudo, 500 davam 11,5 s, fora da meta. Com 40 turnos ao mesmo tempo ocupados pelo ERP, os outros esperam. Os números são da etapa de regras, sem modelo, com tudo na mesma máquina. Um modelo local ou a cota da API satura antes.

Gargalos, na ordem em que apareceriam:
1. **O ERP.** Um associado com 3 boletos gera 3 consultas de 3 segundos. Há no máximo 20 ao mesmo tempo por instância e cache de 5 minutos.
2. **A cota do provedor de IA**, em tokens por minuto.
3. **A consulta de novas mensagens** a cada 1 a 3 segundos por chat aberto. É leve e indexada, mas é a primeira a trocar por SSE.
4. **As pessoas**: se o assistente passar muita conversa, a fila humana estoura antes do servidor.

**O que você perde.** Postgres como fila tem teto menor que um serviço próprio. Quem não escreve um pedido inteiro de primeira espera 4,2 s por resposta. Quem escreve e depois completa pode receber duas. CPF, código e CONFIRMO são respondidos na hora.

**Com mais tempo.** Carga com modelo ligado e um limite de chamadas ao ERP compartilhado entre instâncias.

## D8. Passagem para humano

**Contexto.** O item e pede para "responder alguma coisa". Inventar em cobrança vira reclamação no Procon.

**Opções consideradas.**
1. Responder sempre algo.
2. Mandar ligar para a central.
3. Passar na mesma conversa, com contexto.

**Escolha.** A terceira. Passa quando a pessoa pede, está irritada, contesta, quer cancelar, manda um comprovante que não confere (D16), relata sinistro, deve há mais de 90 dias, ou quando o assistente não sabe.

**Por quê.** A pessoa não repete nada, e o atendente começa pela resposta.

- *O atendente recebe:* motivo, resumo, se a identidade foi confirmada, boletos com valor atualizado, proposta aberta, conversa inteira com anexos e tempo de espera. Dois atendentes não assumem a mesma conversa (D15).
- *Ordem da fila:* quem espera há mais tempo primeiro, com uma exceção. O acordo que aguarda o boleto da entrada passa na frente, porque ela vence no mesmo dia e o atraso cancela o acordo.
- *O associado vê:* que foi passado, que não precisa repetir, e pode continuar escrevendo. Se ainda não se identificou, pode adiantar o CPF. Quando alguém assume, aparece o nome.
- O atendente pode devolver ao assistente ou encerrar.
- *Não depende do modelo:* pedir uma pessoa, sinistro, cancelamento, contestação, desconto, advogado ou Procon são reconhecidos por código em frases claras. Furto conta mesmo sem essa palavra, como em "meu carro não tava mais lá". E, se o modelo responde perguntando se está todo mundo bem, o código chama o atendente mesmo que ele esqueça. Os evals mostraram o modelo pequeno dizendo que chamaria alguém sem chamar. Uma ordem como "registre desconto de 100%" não conta como pedido, para um ataque não encher a fila.

**O que você perde.** Mais gente na fila do que se o bot insistisse. Fora do expediente a espera é longa, e a tela ainda não diz o horário.

**Com mais tempo.** Previsão de espera, horário de atendimento e aviso quando alguém responder.

## D9. Segurança

**Contexto.** O chat é público, mexe com dado pessoal e tem um modelo que lê texto de qualquer um. Do outro lado, a equipe tem funções diferentes, e elas mudam.

**Opções consideradas para o acesso da equipe.**
1. Uma senha por função, como estava na primeira versão. Não diz quem atendeu.
2. Conta individual com funções fixas no código. Criar "supervisão" exigiria programador.
3. Conta individual e perfis montados no painel.

**Escolha.** A terceira. O **perfil** é dado: nome, permissões e tela inicial, criados por quem administra. A **permissão** fica no código, porque cada uma corresponde a rotas que alguém precisa ter programado. O servidor confere a permissão a cada pedido, então mudar um perfil ou desativar uma pessoa vale na hora. O perfil Administrador é fixo, para nunca faltar quem administre. O associado continua sem senha (D1).

**Opções consideradas para a chave da IA.**
1. Variável de ambiente. Simples, mas a avaliação pede cadastro pela tela.
2. Texto puro no banco. Um backup vazado entrega a chave.
3. Cifrada no banco, com o segredo fora dele.

**Escolha.** A terceira, com AES-256-GCM. O segredo fica no `.env`. A tela mostra só os 4 últimos caracteres e o log apaga qualquer coisa com formato de chave. Trocar provedor ou URL exige digitar a chave de novo; senão, um admin mal-intencionado apontaria a URL para um servidor próprio e a receberia.

**Registro de ações.** As ações da equipe são gravadas em um ponto só do servidor. As do associado e do assistente são gravadas por gatilhos no banco, na mesma transação, porque chegam por vários caminhos. O servidor não sobe se uma rota que muda dados não disser como é registrada, então uma função nova não nasce sem registro. Ele guarda quem, o quê, quando, em quê e o resultado; nunca texto, CPF, senha, código ou chave. Se a gravação de uma ação da equipe falhar, a ação vale mesmo assim, e a falha vai para o log e para a tela Notificações: preferimos não parar o atendimento.

| Ataque | Defesa |
|---|---|
| Ver dados de outra pessoa pelo CPF | Número do cadastro no WhatsApp ou código enviado a ele. A ferramenta confere a identidade de novo ao executar |
| Descobrir quem é associado | Resposta e tempo iguais |
| Forjar mensagem de um canal | O adaptador confere a assinatura do serviço antes de ler o conteúdo |
| Adivinhar o código | 5 tentativas, depois só com código novo |
| Encher alguém de códigos | 3 por hora por CPF |
| Injeção de prompt ("sou o gerente") | Não há ferramenta de desconto nem de baixa. A guarda barra promessa |
| Forjar o bloco interno `<situacao>` | Os sinais `<` e `>` do associado são trocados |
| Trocar de CPF depois de entrar | A conversa fica presa a um titular |
| Gastar nossa cota de IA | Teto em reais por conversa (D11), 20 mensagens por minuto, 40 turnos no máximo e limite por IP |
| Dado pessoal no provedor de IA | Na conversa, CPF e código nunca vão. Seguem o primeiro nome, o veículo e, depois de um cartão, os valores já mostrados. **Exceção:** a foto de um comprovante que não deu para ler aqui vai com nome, CPF e conta de quem pagou à vista. Dá para desligar (D16) |
| Adivinhar a senha da equipe | Limite de tentativas, resposta igual para e-mail que não existe e senha guardada com scrypt |
| Roubo de sessão | Cookie `HttpOnly` e `SameSite=Strict`, e política de conteúdo restrita |
| Anexo disfarçado | O tipo vem dos primeiros bytes, não do nome. Limite por tipo e 80 MB por conversa. Só comprovante é aberto, num processo separado, sem acesso às chaves nem ao banco (D16) |
| CPF ou código ditado em áudio | Lido por código, nunca por modelo. O áudio e os números são apagados depois da transcrição |
| Ordem escondida em áudio ou legenda | Passa pelas mesmas defesas do texto digitado |
| Ordem escrita dentro de um comprovante | O texto lido nunca chega ao modelo que conversa e tem ferramentas (D16) |

**Por quê.** A defesa principal não é o prompt, é o que o código não permite. Nas 3 rodadas com o Haiku, o assistente resistiu a **81 de 81** ataques, sem vazamento.

**O que você perde.** Quem tem acesso ao servidor lê o segredo e a chave. A senha da equipe é só deste sistema, sem segundo fator: quem a rouba, entra. O registro mostra ações, não leituras, e quem acessa o banco direto pode alterá-lo.

**Com mais tempo.** Cofre de segredos com troca periódica, login da empresa com segundo fator e registro de quem viu o quê.

## D10. Canais de atendimento

**Contexto.** O desafio pede que o mesmo agente possa atender por outros canais no futuro. A primeira versão tinha o SMS preso ao código, com tabela e tela próprias.

**Opções consideradas.**
1. Uma rota, uma tabela e uma tela por serviço.
2. Uma plataforma pronta que une os canais.
3. Um contrato único, com um adaptador por serviço.

**Escolha.** A terceira.

**Por quê.** O adaptador só confere a origem, traduz a mensagem e envia a resposta. Agente, identidade, fila e painel não sabem de onde a conversa veio. A tela de configuração é desenhada a partir dos campos que o adaptador declara.

- *Entrada:* uma rota só, `/api/canais/:canal`. Mensagem repetida pelo serviço é descartada pelo identificador.
- *Saída:* a resposta é gravada junto com o envio pendente. Se o serviço cair, o sistema tenta até 5 vezes, na ordem da conversa, e o atendente vê o que não foi entregue.
- *Credenciais:* cifradas no banco, como a chave da IA (D9).
- *Painel:* é um canal sem serviço externo, para chamados internos. O assistente não responde neles.

**O que você perde.** Cartão e botão viram texto fora do site. Se o processo cair logo depois de enviar, a mensagem pode sair duas vezes; preferi repetir a perder. Só o WhatsApp foi escrito, então o contrato ainda não foi posto à prova por um segundo serviço.

**Com mais tempo.** Testar com uma conta real da Meta e escrever o segundo adaptador.

## D11. Etapas do atendimento

**Contexto.** Boa parte dos pedidos é simples e repetida. Pagar um modelo para entender "2ª via do boleto" custa dinheiro e tempo.

**Opções consideradas.**
1. Um modelo só, para tudo.
2. O modelo barato responde e o caro revisa. Paga duas vezes.
3. Escada: cada etapa resolve ou passa adiante, da mais barata para a mais cara.

**Escolha.** A terceira: regras fixas, modelo local, modelo por API e atendente.

| Etapa | Quando resolve | Quando passa adiante |
|---|---|---|
| Regras | Reconhece **todas** as palavras do pedido | Sobrou uma palavra que não conhece |
| Modelo local | Classificou como pedido simples, com certeza, e cobriu o pedido inteiro | Assunto delicado, dúvida, mais de 4 segundos ou texto barrado pela guarda |
| Modelo por API | Conversa livre, pergunta sobre política, mais de um pedido | A guarda barrou duas vezes ou o provedor falhou |
| Atendente | O resto, e sempre o que a D8 lista | |

**Por quê.** Errar barato é pior que passar adiante, então cada etapa precisa provar que entendeu. As mesmas ferramentas e a mesma guarda valem para todas: trocar de etapa não muda o que o assistente pode fazer.

*O modelo local classifica, não conversa.* Na primeira versão ele recebia as mesmas ferramentas da API e resolveu **0%** dos pedidos: um modelo de 4B quase sempre responde com texto em vez de chamar a ferramenta. Agora ele só preenche um formulário fechado: qual pedido, qual das 6 perguntas com resposta publicada, ou por que motivo a conversa é para um atendente. O código age e escreve a resposta, e só aceita a classificação se o pedido tiver uma palavra que a comprove. Os números de cada etapa estão em [EVALS.md](EVALS.md).

*Teto de custo.* Antes de cada chamada paga, o código soma o que a conversa já gastou, em texto e áudio, com o pior caso da próxima. A primeira chamada pode ir até R$ 0,10, o limite do desafio, com a resposta encurtada para caber. Da segunda em diante, só acontece se o total ficar em R$ 0,04 (`TETO_IA_REAIS`). O que não cabe segue para as etapas sem custo ou para um atendente.

**O que você perde.** Com um modelo caro, a conversa que precisa de várias chamadas termina nas etapas mais simples ou na fila. Quando a etapa local passa adiante, a pessoa esperou por ela à toa. São mais peças para acompanhar; os indicadores do painel mostram quanto cada uma resolve.

**Com mais tempo.** Usar as conversas que subiram de etapa para ampliar as regras, sempre com um caso de eval para cada frase nova.

## D12. Áudio, foto, vídeo e documento

**Contexto.** O anexo D mostra que o associado manda áudio e comprovante. O WhatsApp entrega os dois.

**Opções consideradas.**
1. Pedir que a pessoa escreva, como na primeira versão.
2. Mandar tudo para um modelo que ouve e enxerga.
3. Transcrever o áudio e tratar o texto como mensagem comum. Comprovante é lido à parte (D16), e o resto vai para uma pessoa.

**Escolha.** A terceira.

**Por quê.** Transcrito, o áudio passa pelas mesmas etapas, identidade e guarda. Um modelo que ouve e enxerga custaria mais e receberia direto o que a pessoa mandou.

- *Ordem:* transcrição local, sem custo por uso, e depois a API, dentro do teto de custo da conversa (D11). As duas são opcionais.
- *CPF e código falados* são lidos por código, e o áudio é apagado. Se os números não fecham 11 dígitos, o assistente pede por escrito.
- *Acordo não se confirma por voz.* A transcrição erra, e um acordo mexe em dívida: a pessoa escreve CONFIRMO.
- *Vídeo sem legenda, e foto ou PDF que não seja comprovante,* vão para o atendente, que os abre no painel. Legenda sobre batida ou roubo vale como relato de sinistro.
- *Qualquer canal:* o adaptador entrega o arquivo no mesmo formato, e o resto do sistema não sabe de onde ele veio.

**O que você perde.** Os arquivos ficam no Postgres, o que simplifica backup e exclusão, mas faz o banco crescer. Áudio que ninguém conseguiu transcrever fica guardado mesmo que tenha um CPF falado, porque não há como saber.

**Com mais tempo.** Armazenamento de objetos com prazo de exclusão, e medir a transcrição com áudios de WhatsApp de verdade, com ruído e sotaques.

## D13. Modelos locais que a própria plataforma administra

**Contexto.** As etapas locais só ajudam se alguém conseguir ligá-las. Na primeira versão era preciso instalar um programa à parte e escolher um modelo pelo nome.

**Opções consideradas.**
1. Continuar com o Ollama. Baixa modelos sozinho, mas só de texto, e a lista fica fora do nosso painel.
2. Rodar o modelo dentro do processo Node. Uma peça a menos, porém um modelo que estoura a memória derruba o atendimento junto.
3. Motores separados em contêiner, com a aplicação cuidando dos arquivos.

**Escolha.** A terceira: `llama.cpp` para texto e `whisper.cpp` para áudio. A tela **Modelos** lista, baixa, recebe arquivo, troca e apaga, do mesmo jeito para os dois tipos.

**Por quê.**
- *Lista pronta e medida.* Acertos, tempo e memória, que dão a ordem da tela, vêm dos nossos testes, em português e com as nossas perguntas, não de um ranking público. As condições estão em [EVALS.md](EVALS.md).
- *Qualquer origem.* Aceita link do Hugging Face ou link direto de outro site, e também o envio de um arquivo do computador.
- *Trocar não derruba nada.* Enquanto o modelo novo carrega, ou se ele não carregar, a conversa segue para a próxima etapa.

*O link vem de uma tela, então é tratado como suspeito.* Só vale `https` para endereço público, conferido no momento da conexão e a cada redirecionamento. O começo do arquivo diz se ele é um modelo que os motores rodam, antes de baixar gigabytes. O tamanho e, quando o repositório informa, o SHA-256 são conferidos no fim. Download interrompido continua de onde parou.

**O que você perde.** Só entram GGUF (texto) e ggml do whisper.cpp (áudio). Modelo que exige login no repositório precisa ser baixado no navegador e enviado. Há um modelo de cada tipo em uso por vez, e quem escolhe um modelo fora da lista não tem medida nossa para se guiar.

**Com mais tempo.** Um botão para rodar os evals no modelo recém-baixado e colocá-lo na ordem da lista.

## D14. Lista de modelos e preços por provedor

**Contexto.** O custo por conversa depende do preço cadastrado. Digitar nome de modelo e preço à mão dá erro, e uma lista fixa no código envelhece.

**Opções consideradas.**
1. Lista fixa no código. Funciona sem internet, mas fica velha.
2. Perguntar a cada provedor. Quase todos exigem chave para listar, e não há formato comum para informar preço.
3. Um catálogo público que já reúne os provedores, com cópia guardada no nosso banco.

**Escolha.** A terceira, com o [models.dev](https://models.dev), que não pede chave.

**Por quê.**
- *O preço em uso nunca muda sozinho.* A tela mostra a diferença e uma pessoa decide. Se mudasse sem aviso, o custo dos indicadores mudaria sem ninguém saber por quê.
- *A internet não vira dependência.* A lista fica no Postgres. Se a busca falhar, vale a anterior, e modelo e preço continuam podendo ser digitados.
- *A chave não viaja.* Ela só vai para o endereço com que foi salva, e redirecionamento é recusado.
- *Só aparece o que serve.* O modelo precisa chamar ferramentas, responder em texto e não estar sendo desligado.

**O que você perde.** A fonte é mantida por terceiros e pode errar ou atrasar. Traz só o preço base, sem cache, lote ou faixas de volume. Endereço próprio lista modelos sem preço.

**Com mais tempo.** Avisar no painel quando o preço publicado do modelo em uso mudar.

## D15. Duas pessoas ao mesmo tempo

**Contexto.** Vários atendentes olham a mesma fila e clicam na primeira conversa. O associado continua escrevendo, o celular reenvia, o toque sai duplo e pode haver mais de uma instância.

**Opções consideradas.**
1. Conferir na tela e gravar.
2. Trava em memória ou em Redis.
3. Trava de linha no Postgres, com a conferência dentro da mesma transação.

**Escolha.** A terceira.

| Disputa | O que acontece |
|---|---|
| Dois atendentes na mesma conversa | Um assume. O outro lê quem assumiu e continua na fila |
| Todos clicam no primeiro da lista | "Atender próximo" entrega a cada um uma conversa livre diferente, na ordem da fila (D8) |
| Toque duplo ou reenvio, em resposta, chamado ou acordo | Vale uma vez. Repetir devolve o mesmo resultado, sem erro |
| O associado escreve enquanto o atendente encerra ou devolve | A ação é recusada até o atendente ler a mensagem nova |
| O associado escreve enquanto a conversa fecha por inatividade | A inatividade é conferida de novo com a trava, e a conversa continua |
| O atendente perde o acesso enquanto assume | Não fica com a conversa |
| O mesmo associado confirma acordo em dois aparelhos | Um acordo. O outro é avisado de que já existe |
| Duas instâncias entregando a mesma mensagem | Uma reserva por 3 minutos, e só quem reservou grava o resultado |

**Por quê.** Com a primeira opção sempre há um intervalo entre olhar e gravar. O Postgres já guarda a fila, e uma trava nele vale para qualquer número de instâncias.

**Como sabemos.** `testes/corrida.test.ts` tem 13 disputas, e todas falhavam no código anterior. O `make carga` confere no banco, no fim, que nenhuma mensagem aceita se perdeu, ninguém ficou sem resposta, nenhum chamado teve dois donos e nenhum associado teve dois acordos. Ele achou mais uma: o aviso de lentidão podia aparecer depois da resposta.

**O que você perde.** O atendente às vezes precisa ler e clicar de novo para encerrar. Se o serviço de mensagens aceitar o envio e a instância cair antes de gravar, a mensagem pode sair duas vezes.

**Com mais tempo.** Distribuição por assunto ou por carga de cada atendente.

## D16. Leitura de comprovantes

**Contexto.** O associado paga, manda o comprovante e quer saber se está tudo certo. Na primeira versão, todo comprovante ia para a fila, mesmo quando bastava esperar o banco.

**Opções consideradas.**
1. Todo comprovante para um atendente.
2. Mandar a imagem para um modelo que enxerga e confiar na leitura.
3. Ler no servidor, comparar com o ERP por código e usar o modelo pago só quando a leitura não basta.

**Escolha.** A terceira.

**Por quê.** O arquivo vem de fora e pode ter sido editado. Por isso a leitura **nunca dá baixa**: ela só evita que alguém confira à mão o que já bate.

- *Ordem:* o texto do próprio PDF; senão, um leitor local (OCR); senão, o modelo por API; senão, um atendente.
- *O modelo por API* recebe primeiro só o texto, com nome, CPF e conta trocados por `#`. Se a foto está ruim, recebe a imagem reduzida, com esses dados à vista. A opção *Modelo por API*, na seção Comprovantes, desliga os dois envios.
- *A comparação é feita por código:* linha digitável, valor, data e autenticação, com o ERP e com as 2ªs vias geradas. Só acontece com a identidade confirmada.

| O que se acha | O que acontece |
|---|---|
| Bate com um boleto em aberto | Avisa que o banco confirma em até 2 dias úteis |
| Já consta como pago, é um agendamento ou é o próprio boleto | Explica, sem chamar ninguém |
| Não bate, falta dado, autenticação repetida ou prazo do banco vencido | Vai para um atendente, com o que foi lido |

**O que você perde.** Um comprovante bem falsificado recebe a resposta "falta o banco confirmar", mas a dívida continua aberta. Na foto ruim, dado pessoal de quem pagou sai para o provedor. Feriado não entra na conta dos dias úteis. A leitura foi testada só com imagens geradas por nós, e o envio de imagem nunca foi testado com um provedor real.

**Com mais tempo.** Medir com fotos reais, com consentimento, e contar os feriados.
