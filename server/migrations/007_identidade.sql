-- Como a pessoa provou quem é. 'telefone': o serviço garante o número de quem escreve, e ele é o do cadastro.
ALTER TABLE conversas ADD COLUMN identificado_por text CHECK (identificado_por IN ('codigo', 'telefone'));
UPDATE conversas SET identificado_por = 'codigo' WHERE identificado_em IS NOT NULL;

-- Enquanto o ERP confere o número, o assistente espera: responder "me diga o CPF" ficaria fora de hora.
ALTER TABLE conversas ADD COLUMN conferindo_ate timestamptz;
