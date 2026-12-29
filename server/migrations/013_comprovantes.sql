-- Leitura do comprovante que o associado manda. Aqui fica só o que serve para comparar com o ERP: nem o texto lido, nem nome, nem CPF.
CREATE TABLE comprovantes (
  anexo_id uuid PRIMARY KEY REFERENCES anexos (id) ON DELETE CASCADE,
  conversa_id uuid NOT NULL REFERENCES conversas (id) ON DELETE CASCADE,
  -- ler: falta abrir o arquivo. conferir: lido, falta comparar com o ERP, o que só acontece com a identidade confirmada.
  estado text NOT NULL DEFAULT 'ler' CHECK (estado IN ('ler', 'conferir', 'pronto')),
  segura boolean NOT NULL DEFAULT false, -- a conversa está esperando esta leitura (conversas.conferindo_ate)
  tentativas int NOT NULL DEFAULT 0,
  proxima_em timestamptz NOT NULL DEFAULT now(),
  lido_por text CHECK (lido_por IN ('pdf', 'local', 'api')),
  linha text, valor int, pago_em date, autenticacao text, agendado boolean NOT NULL DEFAULT false,
  resultado text CHECK (resultado IN ('confere', 'ja_consta', 'agendado', 'boleto', 'atrasado', 'divergente', 'repetido', 'incompleto', 'outro', 'ilegivel', 'sem_erp')),
  boleto_id text,
  criado_em timestamptz NOT NULL DEFAULT now(),
  conferido_em timestamptz
);
CREATE INDEX comprovantes_fila ON comprovantes (proxima_em) WHERE estado <> 'pronto';
CREATE INDEX comprovantes_conversa ON comprovantes (conversa_id);
CREATE INDEX comprovantes_autenticacao ON comprovantes (autenticacao) WHERE autenticacao IS NOT NULL;

ALTER TABLE config_etapas
  ADD COLUMN comprovante_local_ativo boolean NOT NULL DEFAULT true,
  ADD COLUMN comprovante_api_ativo boolean NOT NULL DEFAULT true;

CREATE FUNCTION registrar_comprovante() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO registros (acao, ator_tipo, alvo_tipo, alvo_id, resultado) VALUES ('comprovante.conferido', 'sistema', 'conversa', NEW.conversa_id,
    CASE WHEN NEW.resultado IN ('confere', 'ja_consta', 'agendado') THEN 'ok' WHEN NEW.resultado IN ('ilegivel', 'sem_erp') THEN 'falhou' ELSE 'recusada' END);
  RETURN NULL;
END $$;
CREATE TRIGGER comprovante_conferido AFTER UPDATE ON comprovantes FOR EACH ROW WHEN (NEW.estado = 'pronto' AND OLD.estado <> 'pronto') EXECUTE FUNCTION registrar_comprovante();
