-- PDF do boleto: fica no armazém de arquivos, e o banco guarda só a chave.
ALTER TABLE segundas_vias ADD COLUMN titular text; -- de quem é: quem abre o PDF precisa ser essa pessoa, ou a equipe
-- entrega de um arquivo do armazém: {"chave", "nome"}
ALTER TABLE entregas ADD COLUMN arquivo jsonb;
-- apontavam para um endereço de exemplo, que nunca abriu; o próximo pedido gera de novo
DELETE FROM segundas_vias WHERE dados->>'urlPdf' LIKE 'https://erp.exemplo.test/%';
