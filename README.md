# Autoatendimento de cobrança

Chat em que o associado pede 2ª via, vê quanto deve, simula parcelamento e confere pagamentos, com um assistente de IA que passa para um atendente quando não deve resolver sozinho.

## Subir

Precisa de Node 22 ou mais novo e Docker.

```bash
npm install
npm run setup   # cria o .env com senhas aleatórias, sobe o Postgres, cria as tabelas e compila as telas
npm start
```

O `setup` mostra no final os dois acessos iniciais da equipe. As senhas ficam no `.env`.

Com o `make` instalado, `make iniciar` faz os três passos de uma vez.

| Tela | Endereço | Quem usa |
|---|---|---|
| Entrada do associado e chat | http://localhost:4200 | associado, com CPF e código enviado ao celular do cadastro |
| Login da equipe | http://localhost:4200 | `atendente@associacao.local` e `admin@associacao.local` |
| Chamados | http://localhost:4200/chamados | equipe: conversas de todos os canais em uma fila só, e as concluídas para consulta |
| Simulador de mensagens | http://localhost:4200/simulador | só na demonstração: faz o papel do WhatsApp do associado e mostra os códigos |

Depois do login, cada pessoa cai na tela inicial do seu perfil e só vê o que ele permite.

| Área do painel | Permissão que abre |
|---|---|
| Chamados | Ver conversas; Atender, para responder |
| Indicadores | Ver indicadores |
| Inteligência artificial e Modelos | Configurar a IA |
| Canais | Configurar canais |
| Equipe | Gerenciar equipe |
| Perfis de acesso | Gerenciar perfis |
| Notificações | Ver notificações: falhas de IA, ERP, canais e entregas |
| Registro de ações | Ver registro de ações: quem fez o quê e quando |
| Documentação interna | só o perfil Administrador: este README, os evals, o registro de uso de IA e os textos de `documentacao/` |

Para criar um perfil: entre como administrador, abra **Perfis de acesso**, clique em **Novo perfil**, marque as permissões e escolha a tela inicial. Depois, em **Equipe**, adicione a pessoa com esse perfil. O painel gera uma senha temporária, que ela troca no primeiro acesso.

## Configurar a IA

Cada pedido começa pela etapa mais barata e só sobe quando ela não resolve:

1. **Regras fixas:** respondem na hora, quando entendem todas as palavras do pedido. Vêm ligadas.
2. **Modelo local:** roda no seu servidor, sem custo por uso. Vem desligado.
3. **Modelo por API:** OpenAI ou Anthropic, com a sua chave.
4. **Atendente:** recebe a conversa com um resumo. Batida, roubo e pedido de atendente vão direto para cá.

### Modelo por API

No painel, em **Inteligência artificial**, escolha o provedor, o modelo e informe a chave, use **Testar conexão** e salve. Vale na hora, sem reiniciar. Recomendado: `claude-haiku-5-5` ou `gpt-6-luna`.

A tela lista os modelos e preços atuais de oito provedores (Anthropic, OpenAI, Gemini, Groq, OpenRouter, DeepSeek, Mistral e xAI), e **Buscar de novo** atualiza a lista. Também aceita outro endereço compatível. Sem internet, dá para digitar modelo e preço à mão.

Cada conversa tem um teto de gasto com IA paga, `TETO_IA_REAIS` no `.env`, que vem em R$ 0,04. A primeira chamada pode ir até R$ 0,10. Depois do teto, a conversa segue nas etapas sem custo ou com um atendente. `0` desliga o modelo por API.

Sem nenhum modelo, as regras respondem o que entendem e o resto usa palavras-chave ou vai para um atendente.

### Modelos locais (opcional)

O sistema funciona sem eles, e por isso nem o `npm run setup` nem o `npm start` baixam nada daqui. Para usar, rode uma vez:

```bash
npm run motores
```

Ele baixa as imagens do Docker, cerca de 3 GB, ou 13 GB com placa NVIDIA, e liga os motores. Depois disso, o `npm start` os liga sozinho.

No painel, em **Modelos**, há uma lista de modelos de texto e de áudio medidos por nós. Ela abre por custo-benefício, com um mínimo de acertos para ficar no topo; também dá para ordenar por acertos ou por rapidez. Ali dá para:

- **baixar** um modelo da lista e clicar em **Usar**; a troca vale na hora, sem reiniciar;
- **colar um link** do Hugging Face ou de qualquer outro endereço público com o arquivo;
- **enviar um arquivo** do seu computador;
- **apagar** o que não usa mais, para liberar disco.

Texto usa arquivos `.gguf`; áudio usa modelos `.bin` do whisper.cpp. Os arquivos ficam na pasta `modelos`.

Com placa NVIDIA e o suporte dela no Docker, os motores usam a placa sozinhos. Sem ela funcionam no processador, mais devagar: se há um modelo por API configurado e o local passa de 4 segundos, o sistema pula a etapa.

Quem já tem um servidor compatível com a API da OpenAI, como Ollama ou vLLM, pode informar o endereço em **Inteligência artificial**, na opção **Usar um servidor externo**.

### Áudio, fotos e documentos

O associado pode mandar áudio, foto, PDF e vídeo pelo site e pelo WhatsApp.

**Comprovante** é lido no servidor e comparado com o boleto. Se os dados batem, o associado é avisado de que o banco ainda vai confirmar; se não batem, vai para um atendente. O sistema nunca dá baixa. A leitura vem ligada e, na primeira foto, baixa 6 MB. Quando a foto está ruim e há um modelo por API, a imagem é enviada a ele; para impedir isso, desligue **Modelo por API** na seção **Comprovantes** da tela de IA.

**Vídeo e outros arquivos** vão para o atendente, que os abre no painel.

**Áudio** vira texto e segue as mesmas etapas. Para transcrever, ligue uma das opções em **Inteligência artificial**:

- **No seu servidor:** escolha um modelo de áudio em **Modelos** e ligue a **Transcrição local**.
- **Por API:** usa a chave da OpenAI já cadastrada.

Sem nenhuma delas, o assistente pede para a pessoa escrever.

## Canais

O mesmo assistente e a mesma fila atendem qualquer canal. Hoje existem o site, o WhatsApp e o próprio painel, onde a equipe abre chamados internos.

Para ligar o WhatsApp, abra **Canais** no painel, preencha as credenciais da Meta (WhatsApp Cloud API) e cadastre lá o endereço que a tela mostra. O endereço precisa ser público e com https. A integração foi testada só com respostas simuladas, nunca com uma conta real.

Para acrescentar outro serviço, escreva um adaptador do contrato em `server/canais/tipos.ts` e inclua em `server/canais/registro.ts`. Rota, fila, tela de configuração e simulador já servem para ele.

## Experimentar

Os dados são fictícios. Mande o CPF no chat e pegue o código em `/simulador`. Lá também dá para conversar como se fosse pelo WhatsApp, sem ter conta na Meta: escrevendo do celular do cadastro, o CPF basta e não há código. A tela mostra o celular de cada pessoa e tem um comprovante de exemplo para cada boleto em aberto.

| CPF | Situação |
|---|---|
| 123.456.789-09 | Marcos: 1 boleto vencido há poucos dias |
| 987.654.321-00 | Joana: 3 meses em atraso, pode parcelar em até 4x |
| 222.333.444-05 | Carla: carro e moto |
| 444.555.666-19 | Sérgio: mais de 90 dias, vai para atendente |
| 666.777.888-30 | Lúcia: valor baixo demais para parcelar |
| 777.888.999-41 | Antônio: nada em aberto |

São 60 clientes ao todo, cada um com os boletos em PDF, criados quando o ERP simulado sobe. Todos aparecem em `/simulador`, em **Clientes fictícios**. Os arquivos ficam em `arquivos/`, fora do Git. Para guardar em uma nuvem, troque o armazém em `server/arquivos/armazem.ts`; o adaptador de nuvem não foi escrito.

## Comandos

`make` sozinho lista todos os atalhos. Ele é opcional: a coluna da direita mostra o comando sem ele.

| Atalho | O que faz | Sem make |
|---|---|---|
| `make iniciar` | sobe o sistema; instala, prepara e recompila as telas se precisar | `npm start` |
| `make dev` | sobe com recarga automática, telas em http://localhost:5180 | `npm run dev` |
| `make testar` | testes, com o Postgres de verdade | `npm test` |
| `make checar` | tipos e testes | `npm run typecheck && npm test` |
| `make avaliar` | evals com a IA salva no painel | `npm run eval` |
| `make carga` | teste de carga: associados e atendentes simulados, sem IA (cerca de 30 s) | `npm run carga` |
| `make motores` | opcional: baixa e liga os motores dos modelos locais | `npm run motores` |
| `make senhas` | mostra e-mail e senha dos dois acessos iniciais | ver o `.env` |
| `make psql` | abre o banco | `docker compose exec postgres psql -U cobranca cobranca` |
| `make parar` | para o Postgres e os motores, e mantém os dados | `docker compose --profile motores stop` |
| `make apagar-banco` | apaga conversas e configuração da IA, com confirmação | `docker compose down -v` |

O servidor para com Ctrl+C. Opções dos evals:

```bash
make avaliar casos=quanto-devo       # npm run eval -- --casos=quanto-devo   (mostra a conversa inteira)
make avaliar vezes=3 paralelo=8      # npm run eval -- --vezes=3 --paralelo=8
make avaliar etapas=regras,local     # npm run eval -- --etapas=regras,local (só estas etapas)
make avaliar sem-ia=1                # npm run eval -- --sem-ia              (regras e palavras-chave, sem modelo)
make avaliar prova=1                 # npm run eval -- --prova               (20 frases escritas depois do código pronto)
make carga conversas=500 atendentes=20 chegada=10   # npm run carga -- --conversas=500 --atendentes=20 --chegada=10
```

## Onde está cada coisa

| Pasta | Conteúdo |
|---|---|
| `server/dominio` | regras puras: dinheiro em centavos, datas, CPF, política de parcelamento |
| `server/agente` | um turno do assistente: etapas, regras fixas, prompt, ferramentas, guarda do texto, modo reserva |
| `server/conversa` | entrada de mensagens, fila, identidade, acordo, passagem para humano |
| `server/canais` | contrato dos serviços de mensageria, WhatsApp, download de mídia e envio com repetição |
| `server/ia`, `server/erp` | adaptadores do provedor de IA, do modelo local, da transcrição, da leitura de comprovantes e do ERP |
| `server/modelos`, `motores` | catálogo, download e troca dos modelos locais, e o script que mantém os motores no ar |
| `server/acesso` | usuários, perfis, permissões e senhas |
| `server/http` | rotas e sessões |
| `simulador` | ERP do anexo A, com lentidão e falhas |
| `conhecimento` | documentos originais e o texto revisado que o assistente recebe |
| `documentacao` | operação, segurança e arquitetura, mostradas no painel |
| `web` | telas em React; regras visuais em `design-system` |
| `evals` | casos, runner e resultados |

Leitura: [DECISOES.md](DECISOES.md), [EVALS.md](EVALS.md), [CORTES.md](CORTES.md), [ia-log](ia-log/README.md).
