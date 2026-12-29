# Segurança e dados

## Quem é o associado

Nenhum dado pessoal aparece antes de a pessoa comprovar quem é.

- **Na página:** o associado digita o CPF e recebe um código no celular do cadastro.
- **No WhatsApp:** se o número que escreve é o do cadastro daquele CPF, a identidade é confirmada sem código. Se não é, vale o código.
- A resposta não revela se um CPF existe na base.

O código vale 5 minutos e aceita 5 tentativas. São no máximo 3 códigos por CPF a cada hora e 5 por conversa. A conversa se encerra após 30 minutos sem atividade.

## Quem é da equipe

- A senha é guardada com scrypt, e não pode ser lida de volta.
- A sessão dura 8 horas. O cookie não pode ser lido por scripts nem enviado por outro site.
- São 8 tentativas de senha por conta e 40 por endereço a cada 15 minutos.
- O servidor confere a permissão em cada pedido. Mudar um perfil ou desativar uma pessoa vale na hora.
- Ninguém concede uma permissão que não tem.
- Esta documentação é exclusiva do perfil Administrador e não aparece na edição dos outros perfis.

## Quem resolve cada pedido

O pedido começa no primeiro passo e só sobe quando ele não resolve:

1. **Regras em código:** pedidos com palavras conhecidas.
2. **Modelo local:** só escolhe a categoria do pedido. O texto é do sistema.
3. **Modelo por API:** o que exige conversa. Só entra se o pior caso da chamada couber no saldo da conversa: R$ 0,10 na primeira chamada, R$ 0,04 no total da segunda em diante. Se não cabe, não está configurado ou falha, o modelo local conversa no lugar dele.
4. **Palavras-chave ou atendente:** sem resposta dos modelos, palavras-chave resolvem os pedidos comuns. O resto vai para um atendente, com resumo.

A ordem está em `server/agente/delegacao.ts`.

## O que o assistente não consegue fazer

Os modelos só escolhem entre seis ferramentas. Quem confere e executa é código que não lê a conversa:

- Cada consulta relê no banco quem está identificado. Se o pedido cita um boleto, confere também o dono.
- Só o associado confirma um acordo. Antes de registrar, o sistema refaz a conta com os dados do ERP e a política em vigor.
- Escrever no ERP exige uma autorização de uso único, válida por 10 segundos e só para aquele pedido exato.
- Rotas do ERP fora da lista são recusadas. Dar baixa não está na lista.
- Gatilhos no banco impedem trocar o associado de uma conversa identificada e alterar o conteúdo de um acordo já proposto.

As tentativas de manipulação que o sistema reconhece recebem resposta fixa, sem passar por modelo. Depois de três na mesma conversa, ela segue só com regras, palavras-chave e atendente. Se a mesma mensagem relata um acidente, fala de comprovante ou pede um atendente, a conversa vai para a equipe mesmo assim. Uma tentativa que não for reconhecida ainda encontra as travas acima.

## Comprovantes

- O arquivo vem de fora e pode ter sido editado. Ele nunca dá baixa: só evita que alguém confira à mão o que já bate.
- O que está escrito nele não vira instrução. Nenhum modelo com ferramentas do atendimento recebe esse texto.
- O modelo por API recebe primeiro só o texto, com nome, CPF e conta trocados por `#`.
- Se a foto está ruim e a leitura local não basta, a imagem vai para o provedor, com nome, CPF e conta de quem pagou à vista. Vai uma cópia reduzida, sem os metadados da foto. Para nenhuma imagem sair do servidor, desligue *Modelo por API* na seção Comprovantes.
- Imagem que não parece pagamento, ou que está legível e só não tem código de boleto, não é enviada.
- Quem ainda não se identificou não fica sabendo se o comprovante bate com algum boleto.
- O arquivo é aberto num processo separado, sem acesso às chaves nem à senha do banco.
- O banco guarda o código do boleto, valor, data e autenticação. O texto lido não é guardado.

## O que fica cifrado

As chaves de IA e as credenciais dos canais ficam no banco com AES-256-GCM. A chave da cifra vem do `APP_SECRET`, que fica fora do banco. O painel mostra no máximo os 4 últimos caracteres.

Trocar o `APP_SECRET` tem efeito imediato: as sessões caem, e as chaves de IA e as credenciais dos canais precisam ser cadastradas de novo.

## Boletos em PDF

O PDF só abre para quem se identificou como dono do boleto e para a equipe com permissão de ver conversas. Para os outros, a resposta é a mesma de um boleto que não existe. O simulador mostra os boletos da base fictícia sem essa conferência, e só enquanto não há ERP de verdade configurado.

## Registro de ações

Cada linha diz quem fez, o que fez, quando, em quê e com qual resultado.

- **Nunca entram:** texto de mensagem, CPF, senha, código, chave de IA e o e-mail digitado em uma entrada recusada.
- As ações da equipe são gravadas pelo servidor. As do associado e do assistente são gravadas por gatilhos no banco, na mesma transação da ação.
- Um acesso barrado durante uma conversa também deixa linha, em nome do sistema. Um envio ao ERP barrado no último passo só aparece em Notificações e no log do servidor.
- O servidor não sobe se uma rota que muda dados não disser como é registrada.
- Consultas não são registradas: abrir uma conversa para ler não deixa linha.
- Ninguém apaga o registro pelo painel. Quem tem acesso direto ao banco consegue.

A tela **Registro de ações** mostra até 2.000 linhas por período.

## Se uma credencial vazar

1. Cancele a chave no serviço que a emitiu.
2. Cadastre a nova no painel.
3. Veja no registro quem mudou a configuração e quando.

Se o vazamento for a senha de alguém da equipe, gere uma nova na tela Equipe. As sessões abertas dessa pessoa caem.
