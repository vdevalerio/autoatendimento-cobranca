# Arquitetura

Um processo Node atende a página, o painel e os canais. O Postgres guarda tudo, inclusive as filas.

## Caminho de uma mensagem

1. A mensagem chega pela página ou por um canal e é gravada.
2. O servidor espera 4,2 s de silêncio, para juntar mensagens mandadas em sequência. Se a primeira já é um pedido inteiro, espera 1,2 s.
3. O processador pega a conversa com uma trava no banco, que impede resposta dupla.
4. As etapas ligadas tentam responder nesta ordem: regras, modelo local, modelo por API.
5. A resposta passa por uma conferência antes de sair. Se nenhuma etapa serve, entra a resposta reserva ou a passagem para a equipe.
6. A resposta aparece na página ou entra na fila de entrega do canal.

Se chega mensagem nova durante a preparação, a resposta pode ser descartada e refeita.

## Caminho de um comprovante

1. A foto ou o PDF entra numa fila própria, a tabela `comprovantes`. O assistente espera até 45 segundos pelo resultado.
2. PDF com texto é lido direto. Foto e PDF escaneado passam por um leitor local (OCR), num processo separado.
3. Se faltou o valor ou a data, o modelo por API recebe o texto, sem nome, CPF nem conta. A resposta dele só vale se estiver escrita no texto lido. Se a foto está ruim e isso não basta, ele recebe a imagem e preenche só o que falta. O código do boleto passa pelos dígitos verificadores.
4. O código compara linha digitável, valor, data e autenticação com o ERP e com as 2ªs vias já geradas. Isso só acontece com a identidade confirmada.
5. Se os dados batem, o associado é avisado de que o banco ainda vai confirmar. Se não batem, a conversa vai para um atendente, com o que foi lido.

Nada nesse caminho dá baixa num boleto.

## Onde fica cada parte

| Pasta | O que tem |
|---|---|
| `server/http` | Rotas e sessão. |
| `server/conversa` | Fila, identidade, acordos, mídias, conferência de comprovantes e passagem para a equipe. |
| `server/agente` | Etapas da resposta, ferramentas, regras e conferência. |
| `server/ia` | Provedores, modelo local, áudio, leitura de comprovantes e lista de preços. |
| `server/canais` | Um adaptador por serviço de mensagens, e a fila de entrega. |
| `server/erp` | Cliente do ERP, com limite de chamadas e novas tentativas. |
| `server/arquivos` | Onde os boletos em PDF ficam guardados. É o único lugar a mudar para usar uma nuvem. |
| `server/dominio` | Contas de parcelamento, datas, dinheiro, CPF e telefone. |
| `server/acesso` | Equipe, perfis e permissões. |
| `server/modelos` | Download e troca dos modelos locais. |
| `server/migrations` | Mudanças do banco, em ordem. Arquivo já aplicado não pode mudar: o sistema confere a assinatura de cada um ao subir. |
| `web/src` | Página do associado e painel. |
| `simulador` | ERP simulado, base fictícia de clientes e desenho dos boletos em PDF. |

## Decisões que orientam mudanças

- **Valores e parcelas são calculados no código**, nunca pelo modelo de IA.
- **O acordo só é registrado depois da confirmação do associado.** Registrado, ele vai para um atendente mandar o boleto da entrada, que o ERP não emite. Se o ERP não responder, o acordo fica em dúvida até alguém conferir.
- **A fila é a tabela de conversas.** Não há outro serviço para manter.
- **Os limites de tentativas ficam na memória do processo.** Com mais de um servidor, precisam ir para um lugar comum.
- **As notificações nascem do log.** Para avisar sobre um evento novo, inclua o nome dele em `server/notificacoes.ts`.
- **Toda rota nova que muda dados entra em `server/registro.ts`.**

As razões de cada escolha estão no arquivo `DECISOES.md`, no repositório. A lista de rotas está em *Rotas e registro*.
