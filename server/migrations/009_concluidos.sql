-- Histórico de chamados: do mais recente para o mais antigo, sem ler a tabela inteira.
CREATE INDEX conversas_concluidas ON conversas (encerrada_em DESC, id) WHERE status = 'encerrada' AND passada_em IS NOT NULL;
