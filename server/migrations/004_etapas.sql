-- Etapas do atendimento: regras fixas, modelo local, modelo por API e, por fim, o atendente.
CREATE TABLE config_etapas (
  id            int PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  regras        boolean NOT NULL DEFAULT true,
  local_ativo   boolean NOT NULL DEFAULT false,
  local_url     text NOT NULL DEFAULT 'http://localhost:11434/v1',
  local_modelo  text NOT NULL DEFAULT 'qwen3:4b-instruct',
  atualizada_em timestamptz NOT NULL DEFAULT now()
);
INSERT INTO config_etapas DEFAULT VALUES;

-- etapa: quem deu a resposta que o associado leu. tentativas: por onde o pedido passou e por que subiu.
ALTER TABLE turnos ADD COLUMN etapa text CHECK (etapa IN ('regras', 'local', 'api', 'reserva')),
                   ADD COLUMN tentativas jsonb NOT NULL DEFAULT '[]';
