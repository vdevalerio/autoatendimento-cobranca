-- Registro de ações: quem, o quê, quando e em quê. Nunca o conteúdo: nem texto, nem CPF, nem senha, nem chave.
-- Sem chave estrangeira de propósito: o registro continua valendo depois que o alvo é apagado.
CREATE TABLE registros (
  id bigserial PRIMARY KEY,
  em timestamptz NOT NULL DEFAULT clock_timestamp(),
  acao text NOT NULL,
  ator_tipo text NOT NULL CHECK (ator_tipo IN ('equipe', 'associado', 'sistema', 'desconhecido')),
  ator_id uuid,
  alvo_tipo text,
  alvo_id text,
  resultado text NOT NULL DEFAULT 'ok' CHECK (resultado IN ('ok', 'recusada', 'falhou'))
);
CREATE INDEX registros_em ON registros (em DESC, id DESC);

-- O que o associado e o assistente fazem passa por muitos caminhos (web, mensageria, tarefas de fundo).
-- Aqui, no banco, nenhum deles escapa, e a ação e o registro são gravados juntos ou não são gravados.
CREATE FUNCTION registrar_conversa() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.canal <> 'painel' THEN INSERT INTO registros (acao, ator_tipo, alvo_tipo, alvo_id) VALUES ('conversa.iniciada', 'associado', 'conversa', NEW.id); END IF;
    RETURN NULL;
  END IF;
  IF NEW.identificado_em IS DISTINCT FROM OLD.identificado_em AND NEW.identificado_em IS NOT NULL THEN
    INSERT INTO registros (acao, ator_tipo, alvo_tipo, alvo_id) VALUES ('conversa.identificada', 'associado', 'conversa', NEW.id);
  END IF;
  IF NEW.status = OLD.status THEN RETURN NULL; END IF;
  IF NEW.status = 'fila' THEN
    INSERT INTO registros (acao, ator_tipo, alvo_tipo, alvo_id) VALUES (CASE OLD.status WHEN 'humano' THEN 'conversa.voltou_fila' ELSE 'conversa.passada' END, 'sistema', 'conversa', NEW.id);
  ELSIF NEW.status = 'encerrada' AND NEW.encerrada_por = 'inatividade' THEN
    INSERT INTO registros (acao, ator_tipo, alvo_tipo, alvo_id) VALUES ('conversa.expirada', 'sistema', 'conversa', NEW.id);
  ELSIF NEW.status = 'encerrada' AND NEW.encerrada_por = 'associado' THEN
    INSERT INTO registros (acao, ator_tipo, alvo_tipo, alvo_id) VALUES ('conversa.encerrada', 'associado', 'conversa', NEW.id);
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER conversa_iniciada AFTER INSERT ON conversas FOR EACH ROW EXECUTE FUNCTION registrar_conversa();
CREATE TRIGGER conversa_mudou AFTER UPDATE ON conversas FOR EACH ROW
  WHEN (NEW.status <> OLD.status OR NEW.identificado_em IS DISTINCT FROM OLD.identificado_em) EXECUTE FUNCTION registrar_conversa();

CREATE FUNCTION registrar_mensagem() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO registros (acao, ator_tipo, alvo_tipo, alvo_id) VALUES ('conversa.mensagem', 'associado', 'conversa', NEW.conversa_id);
  RETURN NULL;
END $$;
CREATE TRIGGER mensagem_recebida AFTER INSERT ON mensagens FOR EACH ROW WHEN (NEW.autor = 'associado') EXECUTE FUNCTION registrar_mensagem();

CREATE FUNCTION registrar_codigo() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO registros (acao, ator_tipo, alvo_tipo, alvo_id) VALUES ('codigo.gerado', 'sistema', 'conversa', NEW.conversa_id);
  RETURN NULL;
END $$;
CREATE TRIGGER codigo_gerado AFTER INSERT ON codigos FOR EACH ROW EXECUTE FUNCTION registrar_codigo();

CREATE FUNCTION registrar_proposta() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO registros (acao, ator_tipo, alvo_tipo, alvo_id) VALUES ('acordo.proposto', 'sistema', 'conversa', NEW.conversa_id);
  ELSIF NEW.estado = 'enviando' THEN
    INSERT INTO registros (acao, ator_tipo, alvo_tipo, alvo_id) VALUES ('acordo.confirmado', 'associado', 'conversa', NEW.conversa_id);
  ELSIF NEW.estado IN ('registrada', 'incerta', 'recusada') AND NOT (OLD.estado = 'incerta' AND NEW.estado = 'recusada') THEN
    -- de incerta para recusada só a equipe leva, e essa ação já é registrada na rota do painel
    INSERT INTO registros (acao, ator_tipo, alvo_tipo, alvo_id, resultado) VALUES ('acordo.registro', 'sistema', 'conversa', NEW.conversa_id,
      CASE NEW.estado WHEN 'registrada' THEN 'ok' WHEN 'recusada' THEN 'recusada' ELSE 'falhou' END);
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER proposta_criada AFTER INSERT ON propostas FOR EACH ROW EXECUTE FUNCTION registrar_proposta();
CREATE TRIGGER proposta_mudou AFTER UPDATE ON propostas FOR EACH ROW WHEN (NEW.estado <> OLD.estado) EXECUTE FUNCTION registrar_proposta();

CREATE FUNCTION registrar_segunda_via() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO registros (acao, ator_tipo, alvo_tipo, alvo_id) VALUES ('boleto.segunda_via', 'sistema', 'boleto', NEW.boleto_id);
  RETURN NULL;
END $$;
CREATE TRIGGER segunda_via_gerada AFTER INSERT ON segundas_vias FOR EACH ROW EXECUTE FUNCTION registrar_segunda_via();

-- Notificações do sistema. Título e explicação ficam no código (server/notificacoes.ts); aqui, só o que aconteceu.
CREATE TABLE notificacoes (
  id bigserial PRIMARY KEY,
  evento text NOT NULL,
  detalhe text NOT NULL DEFAULT '',
  vezes int NOT NULL DEFAULT 1,
  criada_em timestamptz NOT NULL DEFAULT now(),
  ultima_em timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX notificacoes_ultima ON notificacoes (ultima_em DESC);
CREATE TABLE notificacoes_lidas (
  usuario_id uuid PRIMARY KEY REFERENCES usuarios (id) ON DELETE CASCADE,
  ate timestamptz NOT NULL
);
