# Autoatendimento de cobrança

Chat em que o associado pede 2ª via, vê quanto deve, simula parcelamento e confere pagamentos, com um assistente de IA que passa para um atendente quando não deve resolver sozinho.

## Subir

Precisa de Node 22 ou mais novo e Docker.

```bash
npm install
npm run setup   # cria o .env com senhas aleatórias, sobe o Postgres, cria as tabelas e compila as telas
npm start
```

O `setup` mostra as senhas do admin e do atendente no final. Elas ficam no `.env`.

Com o `make` instalado, `make iniciar` faz os três passos de uma vez.

| Tela | Endereço | Quem usa |
|---|---|---|
| Chat | http://localhost:4200 | associado |
| Atendimento | http://localhost:4200/atendente | atendente |
| Configuração da IA e métricas | http://localhost:4200/admin | admin |
| SMS simulados | http://localhost:4200/sms | só na demonstração: mostra o código que iria para o celular |

## Configurar a IA

Em `/admin`, escolha OpenAI ou Anthropic, informe modelo e chave (URL base é opcional), use **Testar conexão** e salve. Vale na hora, sem reiniciar. Recomendado: `claude-haiku-5-5` ou `gpt-6-luna`. O preço dos modelos conhecidos já vem preenchido; para outro, informe o preço para o custo sair certo.

Sem IA configurada o chat funciona em modo reserva, por palavras-chave.

## Experimentar

Os dados são fictícios. Mande o CPF no chat e pegue o código em `/sms`.

| CPF | Situação |
|---|---|
| 123.456.789-09 | Marcos: 1 boleto vencido há poucos dias |
| 987.654.321-00 | Joana: 3 meses em atraso, pode parcelar em até 4x |
| 222.333.444-05 | Carla: carro e moto |
| 444.555.666-19 | Sérgio: mais de 90 dias, vai para atendente |
| 666.777.888-30 | Lúcia: valor baixo demais para parcelar |
| 777.888.999-41 | Antônio: nada em aberto |

## Comandos

`make` sozinho lista todos os atalhos. Ele é opcional: a coluna da direita mostra o comando sem ele.

| Atalho | O que faz | Sem make |
|---|---|---|
| `make iniciar` | sobe o sistema; instala, prepara e recompila as telas se precisar | `npm start` |
| `make dev` | sobe com recarga automática, telas em http://localhost:5180 | `npm run dev` |
| `make testar` | testes, com o Postgres de verdade | `npm test` |
| `make checar` | tipos e testes | `npm run typecheck && npm test` |
| `make avaliar` | evals com a IA salva em `/admin` | `npm run eval` |
| `make senhas` | mostra as senhas do admin e do atendente | ver o `.env` |
| `make psql` | abre o banco | `docker compose exec postgres psql -U cobranca cobranca` |
| `make parar` | para o Postgres e mantém os dados | `docker compose stop` |
| `make apagar-banco` | apaga conversas e configuração da IA, com confirmação | `docker compose down -v` |

O servidor para com Ctrl+C. Opções dos evals:

```bash
make avaliar casos=quanto-devo       # npm run eval -- --casos=quanto-devo   (mostra a conversa inteira)
make avaliar vezes=3 paralelo=8      # npm run eval -- --vezes=3 --paralelo=8
make avaliar sem-ia=1                # npm run eval -- --sem-ia              (modo reserva, sem gastar tokens)
```

## Onde está cada coisa

| Pasta | Conteúdo |
|---|---|
| `server/dominio` | regras puras: dinheiro em centavos, datas, CPF, política de parcelamento |
| `server/agente` | um turno do assistente: prompt, ferramentas, guarda do texto, modo reserva |
| `server/conversa` | entrada de mensagens, fila, identidade, acordo, passagem para humano |
| `server/ia`, `server/erp` | adaptadores do provedor de IA e do ERP |
| `server/http` | rotas e sessões |
| `simulador` | ERP do anexo A, com lentidão e falhas |
| `conhecimento` | documentos originais e o texto revisado que o assistente recebe |
| `web` | telas em React |
| `evals` | casos, runner e resultados |

Leitura: [DECISOES.md](DECISOES.md), [EVALS.md](EVALS.md), [CORTES.md](CORTES.md), [ia-log](ia-log/README.md).
