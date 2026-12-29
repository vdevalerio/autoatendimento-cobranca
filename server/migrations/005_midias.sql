-- Áudio, vídeo, foto e documento, vindos do site ou de um serviço de mensageria.
-- baixar: o arquivo ainda está no serviço. transcrever: áudio à espera do texto. apagado: tinha CPF ou código falado.
ALTER TABLE anexos ALTER COLUMN dados DROP NOT NULL,
  ADD COLUMN nome text,
  ADD COLUMN ref text, -- como pedir o arquivo ao serviço
  ADD COLUMN estado text NOT NULL DEFAULT 'pronto' CHECK (estado IN ('baixar','transcrever','pronto','falhou','apagado')),
  ADD COLUMN tentativas int NOT NULL DEFAULT 0,
  ADD COLUMN proxima_em timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN transcrito_por text CHECK (transcrito_por IN ('local','api')),
  ADD COLUMN custo_usd numeric NOT NULL DEFAULT 0;
CREATE INDEX anexos_a_fazer ON anexos (proxima_em) WHERE estado IN ('baixar','transcrever');
CREATE INDEX anexos_conversa ON anexos (conversa_id);

ALTER TABLE entregas ADD COLUMN anexo_id uuid REFERENCES anexos (id);

ALTER TABLE config_etapas
  ADD COLUMN audio_local_ativo  boolean NOT NULL DEFAULT false,
  ADD COLUMN audio_local_url    text NOT NULL DEFAULT 'http://localhost:8000/v1',
  ADD COLUMN audio_local_modelo text NOT NULL DEFAULT 'Systran/faster-whisper-small',
  ADD COLUMN audio_api_ativo    boolean NOT NULL DEFAULT false,
  ADD COLUMN audio_api_modelo   text NOT NULL DEFAULT 'gpt-transcribe',
  ADD COLUMN audio_api_preco    numeric NOT NULL DEFAULT 0.0045; -- US$ por minuto
