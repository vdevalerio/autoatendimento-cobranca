import { createHmac } from 'node:crypto';
import { iguais } from '../segredos.ts';
import { classeDe, MAIOR_ARQUIVO } from '../dominio/midia.ts';
import { baixar, type Canal, chamar, type Dados, type Evento, FalhaCanal, json, lerJson, Recusado } from './tipos.ts';

const API = 'https://graph.facebook.com/v27.0';

const doApp = (d: Dados) => ({ Authorization: `Bearer ${d.token}` });
/** Quem escolheu não mostrar o telefone chega só com um id da Meta, que se responde em outro campo. */
const TELEFONE = /^\d{6,20}$/;
const para = (contato: string) => (TELEFONE.test(contato) ? { to: `+${contato}` } : { recipient: contato });
/** O token vai junto no download: só para endereços da própria Meta. */
const DA_META = /(^|\.)(fbsbx\.com|facebook\.com|fbcdn\.net|whatsapp\.net)$/;

function conteudo(m: any): Pick<Evento, 'texto' | 'midia' | 'avulso'> {
  const dentro = m[m.type] ?? {}, texto = String(m.text?.body ?? dentro.caption ?? m.button?.text ?? m.interactive?.button_reply?.title ?? m.interactive?.list_reply?.title ?? '');
  const ref = dentro.id ? String(dentro.id) : undefined;
  if (m.type === 'sticker') return { texto, avulso: 'figurinha' };
  if (ref && (m.type === 'image' || m.type === 'audio' || m.type === 'video')) return { texto, midia: { classe: m.type === 'image' ? 'imagem' : m.type, ref } };
  // foto mandada "como documento" para não perder qualidade; planilhas e textos não são aceitos
  if (ref && m.type === 'document' && /^(application\/pdf|image\/|audio\/|video\/)/.test(dentro.mime_type ?? '')) return { texto, midia: { classe: classeDe(dentro.mime_type), ref, nome: dentro.filename } };
  return texto && !ref ? { texto } : { texto, avulso: 'outro' };
}

/**
 * WhatsApp Cloud API (Meta). Texto livre só chega até 24 h depois da última mensagem da pessoa. Por isso o código
 * de identidade funciona para quem está no WhatsApp; para quem está no site, falta um modelo aprovado pela Meta.
 */
export const whatsapp: Canal = {
  id: 'whatsapp', nome: 'WhatsApp', descricao: 'Número comercial na API oficial da Meta.',
  preparo: 'No painel da Meta, cadastre o endereço abaixo como webhook, com o mesmo token de verificação, e assine o campo "messages".',
  campos: [
    { nome: 'numeroId', rotulo: 'ID do número de telefone', ajuda: 'Só números. Não é o telefone em si.' },
    { nome: 'token', rotulo: 'Token de acesso', secreto: true },
    { nome: 'segredoApp', rotulo: 'Chave secreta do app', secreto: true, ajuda: 'Confere se a mensagem veio mesmo da Meta.' },
    { nome: 'verificacao', rotulo: 'Token de verificação', secreto: true, ajuda: 'Você inventa. Use o mesmo na Meta.' },
  ],
  maxTexto: 4096, exemploContato: '5562999990000',
  contatoDoCadastro: (a) => (/^\d{10,11}$/.test(a.telefone) ? `55${a.telefone}` : null),
  // a Meta assina cada mensagem com o número de quem escreveu; sem o 55, um número de outro país poderia parecer daqui
  telefoneGarantido: (contato) => (/^55\d{10,11}$/.test(contato) ? contato.slice(2) : null),
  receber(p, d) {
    if (p.metodo === 'GET') {
      if (p.consulta['hub.mode'] !== 'subscribe' || !iguais(p.consulta['hub.verify_token'] ?? '', d.verificacao!)) throw new Recusado();
      return { eventos: [], resposta: { tipo: 'text/plain', corpo: p.consulta['hub.challenge'] ?? '' } };
    }
    const esperada = 'sha256=' + createHmac('sha256', d.segredoApp!).update(p.corpo).digest('hex');
    if (!iguais(p.cabecalhos['x-hub-signature-256'] ?? '', esperada)) throw new Recusado();
    const eventos: Evento[] = [];
    for (const e of lerJson(p).entry ?? []) for (const { value: v } of e.changes ?? []) {
      if (v?.metadata?.phone_number_id !== d.numeroId) continue; // avisos de entrega e outros números do mesmo app
      for (const m of v.messages ?? []) {
        if (m.type === 'reaction') continue;
        const contato = m.from ?? m.from_user_id;
        if (!contato || !m.id) continue; // sem remetente, duas pessoas cairiam na mesma conversa
        const nome = v.contacts?.find((c: any) => (m.from ? c.wa_id === m.from : c.user_id === m.from_user_id))?.profile?.name;
        eventos.push({ contato: String(contato), idExterno: String(m.id), nome, ...conteudo(m) });
      }
    }
    return { eventos };
  },
  async enviar(d, contato, texto) {
    await chamar('WhatsApp', `${API}/${encodeURIComponent(d.numeroId!)}/messages`, json({
      messaging_product: 'whatsapp', recipient_type: 'individual', ...para(contato), type: 'text', text: { body: texto, preview_url: false },
    }, doApp(d)));
  },
  async baixarMidia(d, ref) {
    const m = await chamar<{ url?: string; mime_type?: string; file_size?: number }>('WhatsApp', `${API}/${encodeURIComponent(ref)}?phone_number_id=${encodeURIComponent(d.numeroId!)}`, { headers: doApp(d) });
    const url = URL.canParse(m.url ?? '') ? new URL(m.url!) : null;
    if (!url || url.protocol !== 'https:' || !DA_META.test(url.hostname)) throw new FalhaCanal('WhatsApp não informou o endereço do arquivo.', true);
    if (Number(m.file_size) > MAIOR_ARQUIVO) throw new FalhaCanal('O arquivo passa do tamanho aceito.', true);
    return { dados: await baixar('WhatsApp', url.href, doApp(d), MAIOR_ARQUIVO), tipo: m.mime_type ?? '' };
  },
  tiposMidia: ['image/jpeg', 'image/png', 'application/pdf', 'audio/mpeg', 'audio/mp4', 'audio/aac', 'audio/amr', 'audio/ogg', 'video/mp4', 'video/3gpp'],
  async enviarMidia(d, contato, m) {
    const corpo = new FormData();
    corpo.set('messaging_product', 'whatsapp');
    corpo.set('type', m.tipo);
    corpo.set('file', new Blob([new Uint8Array(m.dados)], { type: m.tipo }), m.nome);
    const base = `${API}/${encodeURIComponent(d.numeroId!)}`;
    const { id } = await chamar<{ id?: string }>('WhatsApp', `${base}/media`, { method: 'POST', headers: doApp(d), body: corpo }, 40_000);
    if (!id) throw new FalhaCanal('WhatsApp não aceitou o arquivo.');
    const tipo = { imagem: 'image', audio: 'audio', video: 'video', documento: 'document' }[classeDe(m.tipo)];
    await chamar('WhatsApp', `${base}/messages`, json({ messaging_product: 'whatsapp', recipient_type: 'individual', ...para(contato), type: tipo,
      [tipo]: { id, ...(tipo === 'document' && { filename: m.nome }) } }, doApp(d)));
  },
  async testar(d) {
    const r = await chamar<{ display_phone_number?: string }>('WhatsApp', `${API}/${encodeURIComponent(d.numeroId!)}?fields=display_phone_number`, { headers: doApp(d) });
    return r.display_phone_number ?? 'número confirmado';
  },
};
