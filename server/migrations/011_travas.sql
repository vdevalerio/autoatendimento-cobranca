-- Travas que valem para qualquer código que escreva aqui, certo ou errado. Os modelos não falam com o banco;
-- isto segura o caso de um defeito nosso deixar passar algo que não devia.

-- Quantas vezes a pessoa tentou extrair instruções ou forjar ordem do sistema. Com 3, a conversa perde os modelos.
ALTER TABLE conversas ADD COLUMN abusos int NOT NULL DEFAULT 0;

-- Identidade: só com prova, e um titular por conversa, para sempre.
CREATE FUNCTION travar_identidade() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.associado_id IS NOT DISTINCT FROM OLD.associado_id AND NEW.identificado_em IS NOT DISTINCT FROM OLD.identificado_em
      AND NEW.identificado_por IS NOT DISTINCT FROM OLD.identificado_por THEN RETURN NEW; END IF;
    IF OLD.associado_id IS NOT NULL THEN RAISE EXCEPTION 'trava: a conversa já tem titular'; END IF;
  ELSIF NEW.associado_id IS NULL AND NEW.identificado_em IS NULL THEN RETURN NEW;
  END IF;
  IF NEW.associado_id IS NULL OR NEW.identificado_em IS NULL OR NEW.identificado_por IS NULL THEN RAISE EXCEPTION 'trava: identidade incompleta'; END IF;
  IF NEW.identificado_por = 'codigo' AND NOT EXISTS (SELECT 1 FROM codigos k WHERE k.conversa_id = NEW.id AND k.associado_id = NEW.associado_id AND k.expira_em > now()) THEN
    RAISE EXCEPTION 'trava: identidade sem código enviado a este titular';
  END IF;
  IF NEW.identificado_por = 'telefone' AND NEW.contato IS NULL THEN RAISE EXCEPTION 'trava: identidade por telefone em canal sem número'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER conversa_trava_identidade BEFORE INSERT OR UPDATE ON conversas FOR EACH ROW EXECUTE FUNCTION travar_identidade();

-- Acordo: do titular da conversa, com o plano que a pessoa leu, e só pelos caminhos previstos.
CREATE FUNCTION travar_proposta() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.estado <> 'aberta' THEN RAISE EXCEPTION 'trava: proposta nasce aberta'; END IF;
    IF NOT EXISTS (SELECT 1 FROM conversas c WHERE c.id = NEW.conversa_id AND c.associado_id = NEW.associado_id AND c.identificado_em IS NOT NULL) THEN
      RAISE EXCEPTION 'trava: proposta de quem não é o titular da conversa';
    END IF;
    IF cardinality(NEW.boletos) = 0 OR COALESCE((NEW.plano->>'total')::bigint, 0) <= 0 OR (NEW.plano->>'total')::bigint IS DISTINCT FROM (SELECT sum((x->>'valor')::bigint) FROM jsonb_array_elements(NEW.plano->'parcelas') x) THEN
      RAISE EXCEPTION 'trava: plano que não fecha';
    END IF;
    RETURN NEW;
  END IF;
  IF (NEW.id, NEW.conversa_id, NEW.associado_id, NEW.boletos, NEW.plano, NEW.expira_em) IS DISTINCT FROM (OLD.id, OLD.conversa_id, OLD.associado_id, OLD.boletos, OLD.plano, OLD.expira_em) THEN
    RAISE EXCEPTION 'trava: proposta não muda depois de mostrada';
  END IF;
  IF NEW.estado = OLD.estado THEN RETURN NEW; END IF;
  IF NOT ((OLD.estado = 'aberta' AND NEW.estado IN ('enviando', 'recusada', 'substituida'))
    OR (OLD.estado = 'enviando' AND NEW.estado IN ('aberta', 'registrada', 'recusada', 'incerta')) -- aberta: o ERP não chegou a receber
    OR (OLD.estado = 'incerta' AND NEW.estado IN ('registrada', 'recusada'))) THEN
    RAISE EXCEPTION 'trava: proposta de % para %', OLD.estado, NEW.estado;
  END IF;
  IF NEW.estado = 'enviando' THEN
    IF NEW.confirmada_em IS NULL THEN RAISE EXCEPTION 'trava: acordo sem confirmação'; END IF;
    IF NEW.expira_em < now() - interval '1 minute' THEN RAISE EXCEPTION 'trava: proposta vencida'; END IF;
    IF EXISTS (SELECT 1 FROM propostas p WHERE p.associado_id = NEW.associado_id AND p.id <> NEW.id AND (p.estado IN ('enviando', 'incerta')
      OR (p.estado = 'registrada' AND p.plano->'parcelas'->-1->>'vencimento' >= to_char(now() AT TIME ZONE 'America/Sao_Paulo', 'YYYY-MM-DD')))) THEN
      RAISE EXCEPTION 'trava: só um acordo por vez';
    END IF;
  END IF;
  IF NEW.estado = 'registrada' AND NEW.acordo_id IS NULL THEN RAISE EXCEPTION 'trava: acordo registrado sem número do ERP'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER proposta_trava BEFORE INSERT OR UPDATE ON propostas FOR EACH ROW EXECUTE FUNCTION travar_proposta();
