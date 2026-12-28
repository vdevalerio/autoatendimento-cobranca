-- Perfis são dados: criados e editados no painel. O que cada permissão libera está em server/acesso/permissoes.ts.
CREATE TABLE perfis (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nome text NOT NULL,
  descricao text NOT NULL DEFAULT '',
  cor text NOT NULL DEFAULT 'azul',
  permissoes text[] NOT NULL DEFAULT '{}',
  inicio text NOT NULL,
  -- o perfil protegido tem sempre todas as permissões e não pode ser editado nem apagado: evita trancar todo mundo para fora
  protegido boolean NOT NULL DEFAULT false,
  criado_em timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX perfis_nome ON perfis (lower(nome));
CREATE UNIQUE INDEX perfis_um_protegido ON perfis (protegido) WHERE protegido;

CREATE TABLE usuarios (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nome text NOT NULL,
  email text NOT NULL,
  senha_hash text NOT NULL,
  perfil_id uuid NOT NULL REFERENCES perfis (id),
  ativo boolean NOT NULL DEFAULT true,
  trocar_senha boolean NOT NULL DEFAULT false,
  ultimo_acesso timestamptz,
  criado_em timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX usuarios_email ON usuarios (lower(email));
CREATE INDEX usuarios_perfil ON usuarios (perfil_id);

CREATE TABLE sessoes (
  token_hash text PRIMARY KEY,
  usuario_id uuid NOT NULL REFERENCES usuarios (id) ON DELETE CASCADE,
  expira_em timestamptz NOT NULL
);
CREATE INDEX sessoes_usuario ON sessoes (usuario_id);

INSERT INTO perfis (nome, descricao, cor, permissoes, inicio, protegido) VALUES
  ('Administrador', 'Acesso total, incluindo perfis e configuração da IA.', 'violeta', '{}', 'indicadores', true),
  ('Atendente', 'Assume conversas da fila e responde os associados.', 'azul', '{conversas.ver,conversas.atender}', 'atendimento', false);

-- A conversa passa a pertencer a um usuário, não a um nome digitado. As que estavam com alguém voltam para a fila.
ALTER TABLE conversas ADD COLUMN atendente_id uuid REFERENCES usuarios (id);
UPDATE conversas SET status = 'fila', atendente = NULL, assumida_em = NULL WHERE status = 'humano';
