# Operação

Como manter o sistema de pé e o que olhar quando algo falha.

## Subir e parar

| Comando | O que faz |
|---|---|
| `make iniciar` | Sobe o banco e o sistema. Na primeira vez, prepara tudo. |
| `make parar` | Para o banco e os motores, sem apagar nada. |
| `make motores` | Opcional. Baixa e liga os motores dos modelos locais. Depois da primeira vez, eles sobem junto com o sistema. |
| `make senhas` | Mostra as senhas iniciais da equipe. Quem já trocou a senha usa a nova. |
| `make checar` | Confere os tipos e roda os testes. |

As mudanças do banco são aplicadas sozinhas quando o servidor sobe. Ao receber o pedido de parar, ele termina as respostas em andamento antes de sair.

## Configuração

O arquivo `.env` guarda a configuração. O `npm run setup` cria o arquivo com senhas e segredo aleatórios.

| Variável | Para que serve |
|---|---|
| `DATABASE_URL` | Endereço do Postgres. |
| `APP_SECRET` | Origem das chaves que protegem credenciais e sessões. Veja *Segurança e dados*. |
| `ADMIN_SENHA`, `ATENDENTE_SENHA` | Senhas dos dois acessos criados na primeira vez. Depois, quem manda é a tela Equipe. |
| `PORTA`, `HOST` | Onde o servidor atende. O padrão é a porta 4200, só nesta máquina. |
| `MODO_DEMO` | Liga o simulador de mensagens, que mostra os códigos de verificação. |
| `CAMBIO_BRL` | Câmbio usado para mostrar o custo da IA em reais. |
| `TETO_IA_REAIS` | Máximo em reais que uma conversa gasta com IA paga, texto e áudio somados. Padrão 0,04. A primeira chamada pode ir até R$ 0,10. `0` desliga o modelo por API. |
| `ERP_URL` | Endereço do ERP. Vazio, sobe o simulador junto. |
| `PASTA_MODELOS` | Pasta dos modelos locais. |
| `PASTA_ARQUIVOS` | Pasta dos boletos em PDF. Vazia, usa `arquivos`, dentro do projeto. |
| `MOTOR_TEXTO_URL`, `MOTOR_AUDIO_URL` | Endereço dos motores, quando não são os do Docker Compose. |
| `PROXIES_CONFIAVEIS` | Quantos proxies ficam na frente do servidor. Sem isso, o limite por endereço conta o proxy, e não a pessoa. |

## Modelos locais

- A tela **Modelos** separa o que já está neste servidor do que falta baixar.
- Para aproveitar um arquivo que você já tem, copie para a pasta de modelos. Ele aparece na tela em alguns segundos, sem religar o servidor.
- Se o arquivo é idêntico a um do catálogo, ele é reconhecido e a tela não oferece baixar de novo.
- **Apagar** tira o arquivo do disco. Se o modelo está em uso, a etapa dele desliga até você escolher outro.

## Leitura de comprovantes

Fica em **Inteligência artificial**, na seção *Comprovantes*, e já vem ligada. O leitor local usa a CPU e perto de 900 MB de memória enquanto trabalha, e fecha depois de 5 minutos sem uso. Na primeira foto, ele baixa 6 MB para `ocr/`, dentro da pasta de modelos. Sem internet nessa hora, os comprovantes em foto vão para um atendente; PDF com texto continua sendo lido.

Quando a foto está ruim, a imagem vai para o modelo por API, se ele estiver ligado e couber no teto de custo da conversa. O modelo configurado precisa aceitar imagens; se não aceita, o comprovante vai para um atendente.

| O que o sistema acha | O que acontece |
|---|---|
| Os dados batem com um boleto em aberto | Avisa que o banco confirma em até 2 dias úteis. |
| O pagamento já consta no ERP | Avisa que não falta nada. |
| É um agendamento, ou é o próprio boleto | Explica, sem chamar ninguém. |
| Valor ou boleto não bate, falta dado, autenticação repetida, ou passou de 2 dias úteis sem constar | Vai para um atendente. |

Feriados não entram na conta dos dias úteis: perto de um, o comprovante pode ir para um atendente antes da hora.

Para testar, abra o simulador de mensagens. Na lista de clientes, cada boleto em aberto tem um comprovante de exemplo, em PDF ou foto.

## Boletos em PDF

O ERP simulado cria, ao subir, o PDF de todos os boletos dos 60 clientes da base fictícia. Os outros associados simulados ganham o PDF quando pedem a 2ª via. Boleto vencido sai com multa, juros e vencimento novo; boleto a vencer sai igual ao original.

Os arquivos ficam em `arquivos/boletos/<associado>/<boleto>/`, fora do Git. Como os vencimentos acompanham o dia de hoje, cada dia de uso cria originais novos, cerca de 1 MB. A pasta pode ser apagada quando quiser: o que faltar é criado de novo, mas o PDF de conversas de dias anteriores deixa de abrir.

O endereço do arquivo nunca vai para o associado. No site, ele abre por `/api/boletos/...`, que confere a cada vez se a conversa é da pessoa dona do boleto. No WhatsApp, o PDF vai como documento.

**Para trocar a pasta por uma nuvem** (S3, R2, Google Cloud Storage, Azure Blob):

1. Escreva em `server/arquivos/` um objeto com os cinco métodos do contrato `Armazem`: `guardar`, `ler`, `existe`, `endereco` e `chaveDe`.
2. Devolva esse objeto na função `armazem()`, no fim de `server/arquivos/armazem.ts`.
3. Mantenha o balde privado e copie a pasta `boletos/` com as mesmas chaves.

Se o ERP de verdade devolver um endereço de PDF que não é desse armazém, o sistema mostra o link do ERP como veio.

## Antes de abrir ao público

1. Coloque `MODO_DEMO=false`. Com ele ligado, qualquer pessoa vê os códigos e passa pela verificação de identidade.
2. Use HTTPS na frente do servidor e informe `PROXIES_CONFIAVEIS`.
3. Troque as senhas iniciais no painel.
4. Guarde uma cópia do `APP_SECRET` fora do servidor e longe da cópia do banco.
5. Configure e teste um canal que entregue o código de verificação.

## Quando algo falha

Comece por **Notificações**. Cada aviso diz o que houve e aponta a tela certa. O log do servidor sai no terminal, uma linha JSON por evento, com o detalhe técnico.

| Sinal | O que conferir |
|---|---|
| O modelo por API falhou | Chave, saldo e nome do modelo em Inteligência artificial. Enquanto isso, o atendimento usa a resposta reserva ou passa para a equipe. |
| O modelo por API quase não é usado | É o esperado: regras e modelo local vêm antes. Se o turno mostra "teto de custo da conversa", a próxima chamada passaria do limite. Use um modelo mais barato ou aumente `TETO_IA_REAIS`. |
| O modelo local não responde | Se os motores já foram baixados com `make motores`, se estão ligados e se há memória livre. |
| O sistema não sobe e fala em "Migração alterada" | Alguém mudou um arquivo de `server/migrations` que este banco já tinha aplicado. Desfaça a mudança e escreva uma migração nova. Em banco de teste, `make apagar-banco` e `npm run setup` recriam tudo. |
| O ERP demorou ou recusou | Uma vez ou outra é esperado, e o sistema tenta de novo. Muitas seguidas indicam ERP fora do ar. |
| Um acordo ficou em dúvida | Confira no ERP se o acordo existe e marque o resultado na conversa. O sistema não reenvia sozinho, para não registrar duas vezes. |
| Um atendimento chegou como "Enviar boleto da entrada" | O acordo já está no ERP. Emita o boleto da entrada e anexe na conversa. Ela vence no dia da confirmação, e por isso esses atendimentos ficam no começo da fila. Se o dia já passou, confirme o novo prazo com a cobrança antes de mandar. |
| Uma mensagem não foi entregue | O motivo está na tela Canais. São até 5 tentativas. |
| Um código não foi enviado | O canal de envio. Sem código, o associado não se identifica por esse caminho. |

`GET /api/saude` responde `{"ok":true}` quando o servidor e o banco estão no ar.

## Cópia de segurança

Copie o banco e o `APP_SECRET`, em lugares separados. A cópia do banco sem o segredo não abre as credenciais. Os modelos locais podem ser baixados de novo. Os boletos em PDF são cópias do que está no ERP.

O registro de ações e as notificações não são apagados sozinhos. Defina por quanto tempo guardar antes de o volume crescer.
