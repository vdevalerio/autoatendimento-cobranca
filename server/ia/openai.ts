import OpenAI from 'openai';
import { comNovaChance, LIMITE_IA_MS, MAX_TOKENS, type ModeloIa } from './tipos.ts';

/**
 * Serve para a OpenAI e para quem fala o mesmo formato (Gemini, Groq, Ollama). Usamos Chat Completions,
 * e não a Responses API, porque é o denominador comum dos provedores gratuitos.
 */
export function modeloOpenAi(c: { chave: string; urlBase?: string | null; modelo: string; precos: ModeloIa['precos']; limiteMs?: number; tentativas?: number }): ModeloIa {
  const cliente = new OpenAI({ apiKey: c.chave, baseURL: c.urlBase || undefined, timeout: c.limiteMs ?? LIMITE_IA_MS, maxRetries: 0, logLevel: 'off' });
  // Os modelos GPT recentes só aceitam ferramentas em Chat Completions com reasoning_effort 'none';
  // os antigos nem conhecem o parâmetro. O mesmo vale para max_tokens x max_completion_tokens.
  let semRaciocinio = /^(gpt-[5-9]|o\d)/.test(c.modelo);
  let limiteNovo = true;
  return {
    id: c.modelo, precos: c.precos,
    async gerar(p) {
      const chamar = () => cliente.chat.completions.create({
        model: c.modelo,
        ...(limiteNovo ? { max_completion_tokens: p.maxSaida ?? MAX_TOKENS } : { max_tokens: p.maxSaida ?? MAX_TOKENS }),
        ...(semRaciocinio && { reasoning_effort: 'none' as const }),
        messages: [{ role: 'system', content: p.sistema }, ...p.mensagens.map((m): OpenAI.ChatCompletionMessageParam => (m.imagem
          ? { role: 'user', content: [{ type: 'image_url', image_url: { url: `data:image/jpeg;base64,${m.imagem}`, detail: 'high' } }, { type: 'text', text: m.texto }] } : { role: m.papel, content: m.texto }))],
        ...(p.esquema ? { temperature: 0, response_format: { type: 'json_schema' as const, json_schema: { name: 'pedido', strict: true, schema: p.esquema } } } : { tools: p.ferramentas.map((f) => ({ type: 'function' as const,
          function: { name: f.nome, description: f.descricao, parameters: f.parametros as unknown as Record<string, unknown> } })) }),
      });
      let r: OpenAI.ChatCompletion | undefined;
      for (let ajustes = 0; !r; ajustes++) {
        try { r = await (c.tentativas === 0 ? chamar() : comNovaChance(chamar)); } catch (e) {
          if (!(e instanceof OpenAI.BadRequestError) || ajustes >= 2) throw e;
          if (/reasoning/i.test(e.message)) semRaciocinio = !semRaciocinio;
          else if (/max_(completion_)?tokens/i.test(e.message)) limiteNovo = !limiteNovo;
          else throw e;
        }
      }
      const escolha = r.choices[0];
      const cacheLido = r.usage?.prompt_tokens_details?.cached_tokens ?? 0;
      return {
        cortada: escolha?.finish_reason === 'length',
        uso: { entrada: (r.usage?.prompt_tokens ?? 0) - cacheLido, saida: r.usage?.completion_tokens ?? 0, cacheLido, cacheEscrito: 0 },
        texto: (escolha?.message.content ?? '').replace(/<think>[\s\S]*?<\/think>/g, '').trim(),
        chamadas: escolha?.finish_reason === 'length' ? [] : (escolha?.message.tool_calls ?? []).flatMap((t) => {
          if (t.type !== 'function') return [];
          try { return [{ nome: t.function.name, args: JSON.parse(t.function.arguments || '{}') as unknown }]; } catch { return []; }
        }),
      };
    },
  };
}
