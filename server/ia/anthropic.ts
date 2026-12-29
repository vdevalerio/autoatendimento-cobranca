import Anthropic from '@anthropic-ai/sdk';
import { comNovaChance, LIMITE_IA_MS, MAX_TOKENS, type ModeloIa } from './tipos.ts';

export function modeloAnthropic(c: { chave: string; urlBase?: string | null; modelo: string; precos: ModeloIa['precos'] }): ModeloIa {
  const cliente = new Anthropic({ apiKey: c.chave, baseURL: c.urlBase || undefined, timeout: LIMITE_IA_MS, maxRetries: 0, logLevel: 'off' });
  // Haiku 4.5 e anteriores rejeitam `effort`. Tentamos uma vez e lembramos a resposta.
  let comEsforco = true;
  return {
    id: c.modelo, precos: c.precos,
    async gerar(p) {
      const chamar = () => comNovaChance(() => cliente.messages.create({
        model: c.modelo, max_tokens: p.maxSaida ?? MAX_TOKENS,
        ...(comEsforco && { output_config: { effort: 'low' as const } }),
        system: [{ type: 'text', text: p.sistema, cache_control: { type: 'ephemeral' } }],
        tools: p.ferramentas.map((f): Anthropic.Tool => ({ name: f.nome, description: f.descricao, input_schema: f.parametros })),
        messages: p.mensagens.map((m) => ({ role: m.papel, content: m.imagem ? [{ type: 'image' as const, source: { type: 'base64' as const, media_type: 'image/jpeg' as const, data: m.imagem } }, { type: 'text' as const, text: m.texto }] : m.texto })),
      }));
      const r = await chamar().catch((e: unknown) => {
        if (comEsforco && e instanceof Anthropic.BadRequestError && /effort|output_config/i.test(e.message)) {
          comEsforco = false;
          return chamar();
        }
        throw e;
      });
      const uso = { entrada: r.usage.input_tokens, saida: r.usage.output_tokens,
        cacheLido: r.usage.cache_read_input_tokens ?? 0, cacheEscrito: r.usage.cache_creation_input_tokens ?? 0 };
      // Só executamos ferramentas de uma resposta completa: 'max_tokens' ou 'refusal' podem trazer chamada pela metade.
      const completa = r.stop_reason === 'tool_use';
      return {
        uso, cortada: r.stop_reason === 'max_tokens',
        texto: r.content.filter((b) => b.type === 'text').map((b) => b.text).join('\n').trim(),
        chamadas: completa ? r.content.filter((b) => b.type === 'tool_use').map((b) => ({ nome: b.name, args: b.input })) : [],
      };
    },
  };
}
