# Arquitetura

Um processo Node atende a página, o painel e os canais. O Postgres guarda tudo, inclusive as filas.

## Caminho de uma mensagem

1. A mensagem chega pela página ou por um canal e é gravada.
2. O servidor espera um instante, para juntar mensagens mandadas em sequência.
3. O processador pega a conversa com uma trava no banco, que impede resposta dupla.
4. As etapas ligadas tentam responder nesta ordem: regras, modelo local, modelo por API.
5. A resposta passa por uma conferência antes de sair. Se nenhuma etapa serve, entra a resposta reserva ou a passagem para a equipe.
6. A resposta aparece na página ou entra na fila de entrega do canal.

Se chega mensagem nova durante a preparação, a resposta pode ser descartada e refeita.

## Onde fica cada parte

| Pasta | O que tem |
|---|---|
| `server/http` | Rotas e sessão. |
| `server/conversa` | Fila, identidade, acordos, mídias e passagem para a equipe. |
| `server/agente` | Etapas da resposta, ferramentas, regras e conferência. |
| `server/ia` | Provedores, modelo local, áudio e lista de preços. |
| `server/canais` | Um adaptador por serviço de mensagens, e a fila de entrega. |
| `server/erp` | Cliente do ERP, com limite de chamadas e novas tentativas. |
| `server/arquivos` | Onde os boletos em PDF ficam guardados. É o único lugar a mudar para usar uma nuvem. |
| `server/dominio` | Contas de parcelamento, datas, dinheiro, CPF e telefone. |
| `server/acesso` | Equipe, perfis e permissões. |
| `server/modelos` | Download e troca dos modelos locais. |
| `server/migrations` | Mudanças do banco, em ordem. |
| `web/src` | Página do associado e painel. |
| `simulador` | ERP simulado, base fictícia de clientes e desenho dos boletos em PDF. |

## Decisões que orientam mudanças

- **Valores e parcelas são calculados no código**, nunca pelo modelo de IA.
- **O acordo só é registrado depois da confirmação do associado.** Se o ERP não responder, o acordo fica em dúvida até alguém conferir.
- **A fila é a tabela de conversas.** Não há outro serviço para manter.
- **Os limites de tentativas ficam na memória do processo.** Com mais de um servidor, precisam ir para um lugar comum.
- **As notificações nascem do log.** Para avisar sobre um evento novo, inclua o nome dele em `server/notificacoes.ts`.
- **Toda rota nova que muda dados entra em `server/registro.ts`.**

As razões de cada escolha estão em *Decisões*, na documentação aberta. A lista de rotas está em *Rotas e registro*.
