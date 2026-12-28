import { createHmac } from 'node:crypto';
import { iguais } from '../segredos.ts';
import { type Canal, chamar, type Evento, json, lerJson, Recusado } from './tipos.ts';

const API = 'https://graph.facebook.com/v27.0';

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
        eventos.push({
          contato: String(m.from), idExterno: String(m.id), nome: v.contacts?.find((c: any) => c.wa_id === m.from)?.profile?.name,
          texto: m.text?.body ?? m[m.type]?.caption ?? m.button?.text ?? '',
          anexo: m.type === 'audio' ? 'audio' : m.type === 'text' || m.type === 'button' ? undefined : 'arquivo',
        });
      }
    }
    return { eventos };
  },
  async enviar(d, contato, texto) {
    await chamar('WhatsApp', `${API}/${encodeURIComponent(d.numeroId!)}/messages`, json({
      messaging_product: 'whatsapp', recipient_type: 'individual', to: `+${contato}`, type: 'text', text: { body: texto, preview_url: false },
    }, { Authorization: `Bearer ${d.token}` }));
  },
  async testar(d) {
    const r = await chamar<{ display_phone_number?: string }>('WhatsApp', `${API}/${encodeURIComponent(d.numeroId!)}?fields=display_phone_number`, { headers: { Authorization: `Bearer ${d.token}` } });
    return r.display_phone_number ?? 'número confirmado';
  },
};
