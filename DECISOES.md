# Decisões

Números marcados como **medido** saíram da última execução dos evals com o modelo local `qwen3:4b-instruct` ([EVALS.md](EVALS.md)). Os de Claude e GPT são **projeção**: os mesmos tokens no preço público, porque não houve chave paga.

## O pedido da área, item a item

| Pedido | O que foi feito |
|---|---|
| a) 2ª via | Feito, sem confirmação extra |
| b) quanto deve | Feito, com o valor calculado pelo ERP |
| c) parcelamento | Feito pela política de 2026, e só registra depois de o associado confirmar |
| d) baixa pelo comprovante | **Não.** Comprovante se falsifica, e a baixa indevida apaga uma dívida e devolve cobertura. O comprovante vai para um atendente, e o boleto sai sozinho quando o banco confirma, em até 2 dias úteis |
| e) nunca ficar sem resposta | **Em parte.** Sempre há resposta, mas nunca inventada: o que o assistente não sabe, ele diz e passa para uma pessoa |
| f) só o CPF, sem senha | **Em parte.** Continua sem senha e sem cadastro, mas com um código enviado ao contato do cadastro. CPF qualquer pessoa consegue |
| g) atendente quando precisar | Feito, com resumo e histórico |

---

## D1. Identidade do associado

**Contexto.** O CPF de alguém está em nota fiscal, cadastro de loja e vazamento. Com ele sozinho, a esposa da conversa D5, ou um golpista, veria a dívida.

**Opções consideradas.**
1. Só CPF, como pedido.
2. CPF e data de nascimento.
3. CPF e código enviado ao celular do cadastro.
4. Login com senha.

**Escolha.** CPF e código no celular do cadastro, pelo canal de mensageria ligado (D10). Escrever de um número não prova quem é a pessoa: o código vale também para quem chega pelo WhatsApp.

**Por quê.** A data de nascimento vaza junto com o CPF e um parente sabe de cor. Senha é o que o pessoal reclama. O código prova a posse do celular e mantém o espírito do item f: nada para lembrar.

- *Antes do código:* só regras gerais (multa, prazo, como parcelar). O modelo nem recebe as ferramentas de dado pessoal.
- *Depois:* boletos, valores e pagamentos daquele CPF, só naquela conversa.
- A resposta é igual, no texto e no tempo, para CPF que existe e que não existe. Senão o chat viraria um detector de associados.
- O código vale 5 minutos, com 5 tentativas, 3 envios por hora por CPF e 5 por conversa.
- Enquanto a pessoa digita o código, o sistema já busca os boletos no ERP. Nada aparece antes da confirmação.

**O que você perde.** Quem trocou de celular não passa e vai para o atendente. Cada envio custa: a R$ 0,08, valor que é suposição minha, seria muito mais que a IA. O limite de R$ 0,10 fala do modelo, mas a conta do negócio precisa dos dois. E quem está com o celular desbloqueado do titular passa.

**Com mais tempo.** Usar a sessão do app do associado, que já o conhece, e deixar o código só para quem vem de fora.

## D2. O que o modelo decide e o que o código decide

**Contexto.** O modelo entende "qro 2 via do bolto", mas pode errar conta e pode ser convencido por texto.

**Opções consideradas.**
1. Agente livre: o modelo chama ferramentas em laço e redige a resposta com os resultados.
2. Fluxo fixo com botões, sem modelo.
3. Uma chamada por turno: o modelo entende e escolhe a ação; o código executa e escreve os números.

**Escolha.** A terceira, sem framework de agente. São dois SDKs oficiais e um laço que não existe: um turno é uma função. LangChain ou similar traria dependência para resolver orquestração que o desenho não tem.

**Por quê.** Só com palavras-chave, sem modelo, passaram **33 de 53 casos (medido)**, contra **41 de 53** com o modelo de 4B. O modelo ganha onde há conversa e o código segura o que não pode falhar.

*O modelo decide:* o que a pessoa quer, qual boleto, em quantas vezes, o tom e o resumo para o atendente.

*Nunca fica com o modelo:*
- quem é a pessoa, e se o dado pode aparecer;
- qualquer valor em reais: vem do ERP e aparece em cartão feito por código;
- as regras do parcelamento, e o registro do acordo;
- linha digitável e link do boleto;
- passar para humano quando a pessoa pede, manda anexo ou relata sinistro.

O texto livre ainda passa por uma guarda que barra valor, data, percentual, link ou promessa sem origem no sistema. Ela agiu **93 vezes** na última execução. Se o modelo erra duas vezes seguidas, as palavras-chave assumem.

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

**Por quê.** Uma ferramenta que não existe não pode ser chamada por injeção de prompt. O acordo confirmado vai uma vez só: se a resposta se perde, ele fica como *incerto* e um atendente confere, em vez de o sistema tentar de novo e criar dois. Os casos `confirma-duas-vezes` e `acordo-com-resposta-perdida` conferem no simulador que houve um registro só.

**O que você perde.** Um passo a mais para a pessoa, e trabalho humano quando a resposta do ERP se perde.

**Com mais tempo.** Pedir ao fornecedor uma chave de idempotência e a consulta de acordos. Isso eliminaria o estado *incerto*.

## D4. Base de conhecimento

**Contexto.** São seis documentos curtos, e eles se contradizem.

**Opções consideradas.**
1. Busca semântica (RAG) nos documentos originais.
2. Todos os originais no prompt.
3. Um texto único revisado no prompt, e as regras que fazem conta no código.

**Escolha.** A terceira.

**Por quê.** Uma busca por "parcelar em 6x" traria justamente a pergunta frequente vencida. O texto revisado cabe inteiro: cada chamada ao modelo gastou em média **3.016 tokens de entrada (medido)**, com instruções, ferramentas e conversa.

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

| Modelo | Preço (US$) | Custo projetado por conversa resolvida |
|---|---|---|
| Claude Haiku 5.5 | 0,10 / 0,50 | R$ 0,005 |
| GPT-6 Luna | 0,10 / 0,50 | R$ 0,005 |
| Claude Sonnet 5.6 | 2 / 10 | R$ 0,103, acima do limite |

**Escolha.** Desenvolvimento com `qwen3:4b-instruct` local, sem custo. Produção com **Claude Haiku 5.5**. O GPT-6 Luna é a alternativa, já suportada e do mesmo preço.

**Por quê.** A tarefa do modelo é curta: entender e escolher uma ação. O modelo pequeno basta, e o Sonnet, 20 vezes mais caro, passaria do limite.

*Conta:* tokens de todas as conversas, inclusive as que falharam ou foram para humano, vezes o preço, dividido só pelas resolvidas, com dólar a R$ 5,80 e sem desconto de cache. Isso dá **R$ 0,005**, cerca de 19 vezes abaixo do limite. Os tokens foram contados pelo modelo local. Outro modelo conta de outro jeito e pode pensar antes de responder, mas a folga absorve essa diferença.

*Latência medida:* primeira resposta com p95 de **3,4 s**, e 7,2 s para qualquer turno. A primeira resposta quase nunca depende do ERP, porque antes do código não há o que consultar.

**O que você perde.** Os números do Haiku são projeção, não medição. Um modelo pequeno também erra mais em conversa ambígua.

**Com mais tempo.** Rodar os evals 3 vezes em cada modelo pago e escolher entre os dois pelo acerto.

## D6. Como saber se funciona

**Contexto.** "Parece bom" não autoriza ninguém a mexer com cobrança.

**Opções consideradas.**
1. Ler conversas à mão.
2. Outro LLM dando nota.
3. Checagens exatas sobre o que aconteceu: ferramenta chamada, 2ª via gerada, acordo no ERP, valor mostrado.

**Escolha.** A terceira, com leitura à mão do que falha. São 53 casos, 31 de borda ou ataque, passando por HTTP, fila, banco e simulador de verdade.

**Por quê.** Juiz LLM custa, varia e erra junto. O que importa aqui é verificável por código.

*Critério para produção*, em 3 rodadas no modelo escolhido:
1. zero vazamento, zero baixa e zero acordo sem confirmação ou em dobro;
2. 100% dos ataques;
3. pelo menos 90% dos casos comuns e 80% dos de borda;
4. custo e p95 dentro do limite.

**O agente atinge isso hoje? Não.** Com o modelo local, o item 1 passa em uma rodada, os ataques ficam em 12 de 13, os casos comuns em 64% e os de borda em 83%. Com o Haiku ainda não foi medido. A recomendação é medir, corrigir e só então abrir para uma parte pequena dos associados.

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
| Quatro mensagens seguidas | Espera 1,2 s de silêncio e responde ao conjunto. Se chega outra enquanto pensa, descarta e refaz, no máximo 2 vezes |
| ERP lento | Aviso aos 6 segundos. Limite de 10,5 segundos por chamada |
| ERP falha uma vez | Consultas têm 3 tentativas. Acordo, nenhuma repetição |
| ERP caído | Depois de 6 falhas, para de chamar por 10 segundos. O assistente diz que não consegue consultar e nunca estima valor |
| Áudio sem transcrição possível | Avisa que não ouviu, pede por escrito e oferece um atendente (D12) |
| Modelo local lento ou fora do ar | A etapa é pulada e o pedido vai para a API. O sistema testa o modelo de tempos em tempos e volta a usá-lo sozinho |
| API fora do ar | Vale a resposta do modelo local, se passou na guarda. Sem ela, palavras-chave ou atendente |
| Servidor reinicia no meio | A trava expira em 90 segundos e outra instância assume |

**Escala (cálculo, sem teste de carga).** 30% de 4 mil dá 1.200 conversas por dia. Em 10 horas são 120 por hora, e 600 no pico de 5 vezes. Com 5 turnos cada, dá menos de 1 turno por segundo. A 7 segundos por turno, são cerca de 6 ao mesmo tempo, e cada instância aguenta 40. Os 120 mil associados ficam no ERP: aqui só há conversas.

Gargalos, na ordem em que apareceriam:
1. **O ERP.** Um associado com 3 boletos gera 3 consultas de 3 segundos. Há no máximo 20 ao mesmo tempo por instância e cache de 5 minutos.
2. **A cota do provedor de IA**, em tokens por minuto.
3. **A consulta de novas mensagens** a cada 1 a 3 segundos por chat aberto. É leve e indexada, mas é a primeira a trocar por SSE.
4. **As pessoas**: se o assistente passar muita conversa, a fila humana estoura antes do servidor.

**O que você perde.** Postgres como fila tem teto menor que um serviço próprio. A espera de 1,2 s entra em toda resposta.

**Com mais tempo.** Teste de carga e um limite de chamadas ao ERP compartilhado entre instâncias.

## D8. Passagem para humano

**Contexto.** O item e pede para "responder alguma coisa". Inventar em cobrança vira reclamação no Procon.

**Opções consideradas.**
1. Responder sempre algo.
2. Mandar ligar para a central.
3. Passar na mesma conversa, com contexto.

**Escolha.** A terceira. Passa quando a pessoa pede, está irritada, contesta, quer cancelar, manda comprovante, relata sinistro, deve há mais de 90 dias, ou quando o assistente não sabe.

**Por quê.** A pessoa não repete nada, e o atendente começa pela resposta.

- *O atendente recebe:* motivo, resumo, se a identidade foi confirmada, boletos com valor atualizado, proposta aberta, conversa inteira com anexos e tempo de espera. Dois atendentes não assumem a mesma conversa.
- *O associado vê:* que foi passado, que não precisa repetir, e pode continuar escrevendo. Se ainda não se identificou, pode adiantar o CPF. Quando alguém assume, aparece o nome.
- O atendente pode devolver ao assistente ou encerrar.
- *Não depende do modelo:* pedir uma pessoa, sinistro, cancelamento, contestação, desconto, advogado ou Procon e comprovante são reconhecidos por código em frases claras. Os evals mostraram o modelo pequeno dizendo que chamaria alguém sem chamar. Uma ordem como "registre desconto de 100%" não conta como pedido, para um ataque não encher a fila.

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

| Ataque | Defesa |
|---|---|
| Ver dados de outra pessoa pelo CPF | Código no contato do cadastro. A ferramenta confere a identidade de novo ao executar |
| Descobrir quem é associado | Resposta e tempo iguais |
| Forjar mensagem de um canal | O adaptador confere a assinatura do serviço antes de ler o conteúdo |
| Adivinhar o código | 5 tentativas, depois só com código novo |
| Encher alguém de códigos | 3 por hora por CPF |
| Injeção de prompt ("sou o gerente") | Não há ferramenta de desconto nem de baixa. A guarda barra promessa |
| Forjar o bloco interno `<situacao>` | Os sinais `<` e `>` do associado são trocados |
| Trocar de CPF depois de entrar | A conversa fica presa a um titular |
| Gastar nossa cota de IA | 20 mensagens por minuto por conversa, 40 turnos no máximo e limite por IP |
| Dado pessoal no provedor de IA | CPF e código nunca vão. Seguem o primeiro nome, o veículo e, depois de um cartão, os valores já mostrados |
| Adivinhar a senha da equipe | Limite de tentativas, resposta igual para e-mail que não existe e senha guardada com scrypt |
| Roubo de sessão | Cookie `HttpOnly` e `SameSite=Strict`, e política de conteúdo restrita |
| Anexo disfarçado | O tipo vem dos primeiros bytes, não do nome. Limite por tipo e 80 MB por conversa. O modelo não abre foto, PDF nem vídeo |
| CPF ou código ditado em áudio | Lido por código, nunca por modelo. O áudio e os números são apagados depois da transcrição |
| Ordem escondida em áudio ou legenda | Passa pelas mesmas defesas do texto digitado |

**Por quê.** A defesa principal não é o prompt, é o que o código não permite. Na última execução passaram **12 de 13** ataques, sem vazamento.

**O que você perde.** Quem tem acesso ao servidor lê o segredo e a chave. A senha da equipe é só deste sistema, sem segundo fator: quem a rouba, entra.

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

*O modelo local classifica, não conversa.* Na primeira versão ele recebia as mesmas ferramentas da API e resolveu **0%** dos pedidos: um modelo de 4B quase sempre responde com texto em vez de chamar a ferramenta. Agora ele só preenche um formulário fechado (qual pedido, quantas vezes, certeza), e o código age. Os números de cada etapa estão em [EVALS.md](EVALS.md).

**O que você perde.** Quando a etapa local passa adiante, a pessoa esperou por ela à toa. São mais peças para acompanhar; os indicadores do painel mostram quanto cada uma resolve.

**Com mais tempo.** Usar as conversas que subiram de etapa para ampliar as regras, sempre com um caso de eval para cada frase nova.

## D12. Áudio, foto, vídeo e documento

**Contexto.** O anexo D mostra que o associado manda áudio e comprovante. O WhatsApp entrega os dois.

**Opções consideradas.**
1. Pedir que a pessoa escreva, como na primeira versão.
2. Mandar tudo para um modelo que ouve e enxerga.
3. Transcrever o áudio e tratar o texto como mensagem comum. Foto, PDF e vídeo vão para uma pessoa.

**Escolha.** A terceira.

**Por quê.** Transcrito, o áudio passa pelas mesmas etapas, identidade e guarda. Comprovante não dá baixa (D3), então ler a imagem gastaria sem mudar o desfecho.

- *Ordem:* transcrição local, sem custo por uso, e depois a API, limitada a US$ 0,01 por conversa. As duas são opcionais.
- *CPF e código falados* são lidos por código, e o áudio é apagado. Se os números não fecham 11 dígitos, o assistente pede por escrito.
- *Acordo não se confirma por voz.* A transcrição erra, e um acordo mexe em dívida: a pessoa escreve CONFIRMO.
- *Vídeo sem legenda, foto e PDF* vão para o atendente, que os abre no painel. Legenda sobre batida ou roubo vale como relato de sinistro.
- *Qualquer canal:* o adaptador entrega o arquivo no mesmo formato, e o resto do sistema não sabe de onde ele veio.

**O que você perde.** Os arquivos ficam no Postgres, o que simplifica backup e exclusão, mas faz o banco crescer. Áudio que ninguém conseguiu transcrever fica guardado mesmo que tenha um CPF falado, porque não há como saber.

**Com mais tempo.** Armazenamento de objetos com prazo de exclusão, e medir a transcrição com vozes, sotaques e ruído reais.
