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

## O que fica cifrado

As chaves de IA e as credenciais dos canais ficam no banco com AES-256-GCM. A chave da cifra vem do `APP_SECRET`, que fica fora do banco. O painel mostra no máximo os 4 últimos caracteres.

Trocar o `APP_SECRET` tem efeito imediato: as sessões caem, e as chaves de IA e as credenciais dos canais precisam ser cadastradas de novo.

## Registro de ações

Cada linha diz quem fez, o que fez, quando, em quê e com qual resultado.

- **Nunca entram:** texto de mensagem, CPF, senha, código, chave de IA e o e-mail digitado em uma entrada recusada.
- As ações da equipe são gravadas pelo servidor. As do associado e do assistente são gravadas por gatilhos no banco, na mesma transação da ação.
- O servidor não sobe se uma rota que muda dados não disser como é registrada.
- Consultas não são registradas: abrir uma conversa para ler não deixa linha.
- Ninguém apaga o registro pelo painel. Quem tem acesso direto ao banco consegue.

A tela **Registro de ações** mostra até 2.000 linhas por período.

## Se uma credencial vazar

1. Cancele a chave no serviço que a emitiu.
2. Cadastre a nova no painel.
3. Veja no registro quem mudou a configuração e quando.

Se o vazamento for a senha de alguém da equipe, gere uma nova na tela Equipe. As sessões abertas dessa pessoa caem.
