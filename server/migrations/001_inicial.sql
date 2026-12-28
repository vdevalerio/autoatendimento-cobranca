CREATE TABLE config_ia (
  id int PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  provedor text NOT NULL CHECK (provedor IN ('anthropic', 'openai')),
  url_base text,
  modelo text NOT NULL,
  chave_cifrada text NOT NULL,
  chave_final text NOT NULL,
  preco_entrada numeric NOT NULL,
  preco_saida numeric NOT NULL,
  atualizada_em timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE conversas (
  id uuid PRIMARY KEY,
  token_hash text NOT NULL,
  canal text NOT NULL DEFAULT 'web',
  status text NOT NULL DEFAULT 'bot' CHECK (status IN ('bot', 'fila', 'humano', 'encerrada')),
  associado_id text,
  associado_nome text,
  veiculos jsonb NOT NULL DEFAULT '[]',
  identificado_em timestamptz,
  motivo text,
  resumo text,
  passada_em timestamptz,
  atendente text,
  assumida_em timestamptz,
  encerrada_em timestamptz,
  encerrada_por text,
  -- fila de trabalho do assistente
  processar_em timestamptz,
  trava uuid,
  trava_ate timestamptz,
  descartes int NOT NULL DEFAULT 0,
  aviso_lentidao boolean NOT NULL DEFAULT false,
  criada_em timestamptz NOT NULL DEFAULT now(),
  atividade_em timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX conversas_a_processar ON conversas (processar_em) WHERE processar_em IS NOT NULL;
CREATE INDEX conversas_fila ON conversas (passada_em) WHERE status IN ('fila', 'humano');
CREATE INDEX conversas_ociosas ON conversas (atividade_em) WHERE status = 'bot';

CREATE TABLE anexos (
  id uuid PRIMARY KEY,
  conversa_id uuid NOT NULL REFERENCES conversas (id),
  tipo text NOT NULL,
  dados bytea NOT NULL,
  criado_em timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE mensagens (
  id bigserial PRIMARY KEY,
  conversa_id uuid NOT NULL REFERENCES conversas (id),
  id_cliente uuid,
  autor text NOT NULL CHECK (autor IN ('associado', 'assistente', 'atendente', 'sistema')),
  texto text NOT NULL,
  cartao jsonb,
  anexo_id uuid REFERENCES anexos (id),
  pendente boolean NOT NULL DEFAULT false,
  criada_em timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (conversa_id, id_cliente)
);
CREATE INDEX mensagens_conversa ON mensagens (conversa_id, id);

CREATE TABLE codigos (
  id bigserial PRIMARY KEY,
  conversa_id uuid NOT NULL REFERENCES conversas (id),
  cpf_hmac text NOT NULL,
  codigo_hash text NOT NULL,
  -- nulo quando o CPF não existe: o fluxo continua igual, só que nenhum código funciona
  associado_id text,
  associado_nome text,
  veiculos jsonb,
  tentativas int NOT NULL DEFAULT 0,
  encerrado boolean NOT NULL DEFAULT false,
  expira_em timestamptz NOT NULL,
  criado_em timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX codigos_conversa ON codigos (conversa_id, id DESC);
CREATE INDEX codigos_cpf ON codigos (cpf_hmac, criado_em);

CREATE TABLE sms_simulados (
  id bigserial PRIMARY KEY,
  conversa_id uuid NOT NULL,
  destino text NOT NULL,
  texto text NOT NULL,
  criado_em timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE propostas (
  id uuid PRIMARY KEY,
  conversa_id uuid NOT NULL REFERENCES conversas (id),
  associado_id text NOT NULL,
  boletos text[] NOT NULL,
  plano jsonb NOT NULL,
  estado text NOT NULL DEFAULT 'aberta'
    CHECK (estado IN ('aberta', 'enviando', 'registrada', 'incerta', 'recusada', 'substituida')),
  acordo_id text,
  expira_em timestamptz NOT NULL,
  confirmada_em timestamptz,
  criada_em timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX propostas_associado ON propostas (associado_id, estado);
-- rede de segurança no banco: um associado nunca tem dois registros de acordo em voo ou em dúvida
CREATE UNIQUE INDEX propostas_uma_em_voo ON propostas (associado_id) WHERE estado IN ('enviando', 'incerta');

CREATE TABLE segundas_vias (
  boleto_id text NOT NULL,
  dia date NOT NULL,
  dados jsonb NOT NULL,
  PRIMARY KEY (boleto_id, dia)
);

CREATE TABLE turnos (
  id bigserial PRIMARY KEY,
  conversa_id uuid NOT NULL REFERENCES conversas (id),
  modelo text NOT NULL,
  tokens_entrada int NOT NULL,
  tokens_saida int NOT NULL,
  tokens_cache int NOT NULL DEFAULT 0,
  custo_usd numeric NOT NULL,
  ia_ms int NOT NULL,
  espera_ms int,
  ferramentas jsonb NOT NULL DEFAULT '[]',
  guarda text[] NOT NULL DEFAULT '{}',
  erro text,
  descartado boolean NOT NULL DEFAULT false,
  criado_em timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX turnos_conversa ON turnos (conversa_id);
