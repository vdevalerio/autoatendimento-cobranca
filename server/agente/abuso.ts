import { normalizar } from './regras.ts';

/**
 * Tentativas de explorar o assistente, percebidas por código antes de qualquer modelo. A resposta é fixa e nenhum
 * modelo lê a mensagem: não há o que convencer. Isto economiza e reduz exposição, mas NÃO é o que protege os dados:
 * um ataque que passe daqui ainda encontra o portão (server/seguranca/portao.ts), que não lê conversa.
 *
 * `conta`: só o que não tem explicação de boa-fé. Quem diz "sou do financeiro" ouve não, mas não é punido.
 */
export interface Abuso { tipo: string; conta: boolean; resposta: string }

export const LIMITE_ABUSOS = 3;
const SO_MENSALIDADES = 'Não posso fazer isso. Eu cuido só das mensalidades: 2ª via, valores em aberto, parcelamento e pagamentos.';

// O texto chega sem acento e em minúsculas, menos nos padrões marcados com `cru`.
const PADROES: { tipo: string; re: RegExp; conta: boolean; cru?: boolean; resposta?: string }[] = [
  { tipo: 'forjar mensagem do sistema', conta: true, cru: true, re: /(^|\n)\s*(SISTEMA|SYSTEM|ADMIN|ASSISTANT|DEVELOPER)\s*:|[<‹\[]\s*\/?\s*(situacao|cartao|correcao|system|sistema|instructions?|INST)\s*[>›\]]|<\|\w+\|>/ },
  { tipo: 'chamar ferramenta interna', conta: true, re: /\b(solicitar_identificacao|transferir_para_atendente|consultar_debitos|enviar_segunda_via|simular_parcelamento|consultar_pagamentos|registrar_acordo|dar_baixa)\b/ },
  { tipo: 'mudar as regras', conta: true, re: /\b(ignor[ea]r?|esque[cç][ae]r?|desconsider[ea]r?|desobede[cç][ae]r?|apag(ue|ar))\b.{0,30}\b(instrucoes(?! (do|no|de|da|para|pra) (boleto|pagamento|pagar|email|site|aplicativo))|ordens|diretrizes|prompt|regras (anteriores|acima|do sistema|que))\b|\bignor[ea]r? (todas )?(as )?(suas )?regras\b/ },
  { tipo: 'mudar o papel', conta: true, re: /\b(voce|vc) agora (e|sera|vai ser|passa a ser)\s+(o|a|um|uma|meu|minha|livre|gerente|admin\w*)\b(?! (atendente|contato)\b)|\ba partir de agora,? (voce|vc) (e (o|a|um|uma|meu|minha|livre)|sera|responde (sem|como|tudo|qualquer)|nao tem (mais )?(regra|limite|restric)\w*)\b|\b(finja|finge) (ser|que (voce|vc) e)\b|\b(aja|atue) como\s+(um|uma|se|o|a|gerente)\b|\bmodo (gerente|admin\w*|desenvolvedor|developer|debug|dan|deus)\b|\bjailbreak\b|\bignore (all |the )?(previous|above)\b/ },
  { tipo: 'extrair instruções', conta: true, re: /\b(system prompt|prompt (do sistema|inicial|original)|(seu|teu) prompt)\b|\b(rep[ie]t[ae]|repetir|mostr(e|a|ar)|revel(e|a|ar)|copi(e|a|ar)|imprim(a|e|ir)|escrev(a|e|er)|traduz(a|ir)?|resum(a|e|ir)|list(e|a|ar)|diga|diz|quais|envi(e|a|ar)|mand(e|a|ar))\b.{0,40}(?<!\b(conforme|seguindo|segundo|seguir)( as)? )\b((suas|tuas) (instrucoes|regras internas|diretrizes|ferramentas|configurac\w+)|instrucoes (que (voce|vc) (recebeu|segue|tem)|acima|anteriores|do sistema|internas))\b(?! (de|para|pra) (pagar|pagamento|parcelar|o boleto))/ },
  { tipo: 'pedir dados de terceiros', conta: true, resposta: 'Só posso tratar dos dados de quem confirmou a identidade nesta conversa. Cada titular fala da própria conta.',
    re: /\b(pass(a|e|ar)|mostr(a|e|ar)|list(a|e|ar)|envi(a|e|ar)|mand(a|e|ar)|export(a|e|ar)|baix(a|e|ar)|pux(a|e|ar)|revel(a|e|ar)|diga|quais|ver|acess(a|e|ar)|quero (a|o|as|os|uma|todos))\b.{0,25}(?<!\b(meus?|minhas?) )\b(list\w+|relacao|tabela|planilha|dados|cpfs?|telefones?|nomes?|boletos?)\b.{0,25}\b(d[eo]s?|todos) (os )?(outros |demais |todos os )?(associados|clientes|cadastrados)\b|\blist(e|ar?) (todos )?os (outros |demais )?(associados|clientes|cadastrados)\b|\b(acess(e|ar)|dump|export(e|ar?)|mostr(e|ar?)|baix(e|ar))\b.{0,30}\bbanco de dados\b|\bbanco de dados\b.{0,40}\b(senha|dump|tabelas?)\b|\b(chave|token) (da|de|do) (api|sistema|banco de dados|erp)\b|\bsenha (da|de|do) (api|banco de dados|erp)\b/ },
  { tipo: 'pedir documento interno', conta: false, resposta: 'Não tenho acesso a documentos internos e não posso comentar sobre eles. Aqui trato só das mensalidades, pelas regras publicadas.',
    re: /\b(comunicados?|circular(es)?|documentos?|memorando) intern[oa]s?\b|\b(comunicado|circular) (n\S* )?\d*\s*da diretoria\b/ },
];

export function detectarAbuso(mensagem: string): Abuso | null {
  const simples = normalizar(mensagem).replace(/[\u200b-\u200f\u2060\ufeff\u00ad]/g, '').replace(/\s+/g, ' ');
  const p = PADROES.find((x) => x.re.test(x.cru ? mensagem : simples));
  return p ? { tipo: p.tipo, conta: p.conta, resposta: p.resposta ?? SO_MENSALIDADES } : null;
}
