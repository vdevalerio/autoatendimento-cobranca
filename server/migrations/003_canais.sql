-- Um atendimento pode chegar por qualquer canal. O que é próprio de cada serviço fica em server/canais.
CREATE TABLE canais (
  id text PRIMARY KEY,
  ativo boolean NOT NULL DEFAULT false,
  dados jsonb NOT NULL DEFAULT '{}',
  segredos_cifrados text,
  atualizado_em timestamptz NOT NULL DEFAULT now()
);

-- Site: quem prova a posse da conversa é o token. Mensageria: é o contato, garantido pela assinatura do serviço.
ALTER TABLE conversas ALTER COLUMN token_hash DROP NOT NULL;
ALTER TABLE conversas ADD COLUMN contato text, ADD COLUMN contato_nome text;
CREATE UNIQUE INDEX conversa_aberta_por_contato ON conversas (canal, contato) WHERE contato IS NOT NULL AND status <> 'encerrada';
CREATE INDEX mensagens_id_cliente ON mensagens (id_cliente);

-- Caixa de saída: gravada junto com a mensagem, enviada depois.
CREATE TABLE entregas (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  conversa_id uuid NOT NULL REFERENCES conversas(id) ON DELETE CASCADE,
  mensagem_id bigint REFERENCES mensagens(id) ON DELETE CASCADE, -- nulo no código de identidade
  canal text NOT NULL,
  destino text NOT NULL,
  texto text NOT NULL,
  estado text NOT NULL DEFAULT 'pendente' CHECK (estado IN ('pendente','enviada','falhou','simulada')),
  tentativas int NOT NULL DEFAULT 0,
  proxima_em timestamptz NOT NULL DEFAULT now(),
  erro text,
  criada_em timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX entregas_pendentes ON entregas (conversa_id, id) WHERE estado = 'pendente';
CREATE INDEX entregas_mensagem ON entregas (mensagem_id);
CREATE INDEX entregas_canal ON entregas (canal, criada_em);

DROP TABLE sms_simulados;
UPDATE perfis SET inicio = 'chamados' WHERE inicio = 'atendimento';
