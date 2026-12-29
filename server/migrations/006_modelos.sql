-- Arquivos de modelo que a plataforma guarda e roda. Vale para qualquer tipo; no máximo um em uso por tipo.
CREATE TABLE modelos (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tipo       text NOT NULL CHECK (tipo IN ('texto','audio')),
  nome       text NOT NULL,
  arquivo    text NOT NULL UNIQUE,
  origem     text NOT NULL CHECK (origem IN ('catalogo','link','envio','pasta')),
  url        text UNIQUE,
  licenca    text,
  bytes      bigint,
  sha256     text, -- o esperado, quando a origem informa; depois de pronto, o conferido
  estado     text NOT NULL CHECK (estado IN ('baixando','recebendo','pronto','falhou')),
  erro       text,
  ativo      boolean NOT NULL DEFAULT false,
  criado_em  timestamptz NOT NULL DEFAULT now(),
  CHECK (NOT ativo OR estado = 'pronto')
);
CREATE UNIQUE INDEX modelos_um_ativo ON modelos (tipo) WHERE ativo;

-- Endereço vazio = motor da própria plataforma, com o modelo em uso. Preenchido = um servidor externo.
ALTER TABLE config_etapas
  ALTER COLUMN local_url DROP NOT NULL, ALTER COLUMN local_url DROP DEFAULT,
  ALTER COLUMN local_modelo DROP NOT NULL, ALTER COLUMN local_modelo DROP DEFAULT,
  ALTER COLUMN audio_local_url DROP NOT NULL, ALTER COLUMN audio_local_url DROP DEFAULT,
  ALTER COLUMN audio_local_modelo DROP NOT NULL, ALTER COLUMN audio_local_modelo DROP DEFAULT;
UPDATE config_etapas SET local_url=NULL, local_modelo=NULL WHERE NOT local_ativo;
UPDATE config_etapas SET audio_local_url=NULL, audio_local_modelo=NULL WHERE NOT audio_local_ativo;
