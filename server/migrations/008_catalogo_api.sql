-- Modelos e preços por provedor de API, guardados para a tela não depender da internet a cada abertura.
-- É consulta: o preço que entra no custo continua sendo o de config_ia, salvo por uma pessoa.
CREATE TABLE catalogo_api (
  servico       text NOT NULL, -- id de um provedor conhecido, ou a URL base de um endereço próprio
  modelo        text NOT NULL,
  nome          text NOT NULL,
  preco_entrada numeric, -- US$ por 1 milhão de tokens; nulo = a origem não informa
  preco_saida   numeric,
  contexto      int,
  lancado_em    text,
  na_conta      boolean NOT NULL DEFAULT false, -- o próprio provedor listou este modelo para a chave usada
  PRIMARY KEY (servico, modelo)
);
CREATE TABLE catalogo_api_buscas (
  servico    text PRIMARY KEY,
  origem     text NOT NULL,
  buscado_em timestamptz NOT NULL DEFAULT now()
);
