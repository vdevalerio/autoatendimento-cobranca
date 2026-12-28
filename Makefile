# Atalhos para o dia a dia. Tudo aqui chama os scripts do package.json, que também funcionam sem o make.
.DEFAULT_GOAL := ajuda
.NOTPARALLEL:
MAKEFLAGS += --no-print-directory

DEPS := node_modules/.package-lock.json
TELAS := web/dist/index.html
FONTES_WEB := web/index.html web/vite.config.ts $(shell find web/src -type f)

# Opções do "make avaliar"
OPCOES_EVAL := $(if $(casos),--casos=$(casos)) $(if $(vezes),--vezes=$(vezes)) $(if $(paralelo),--paralelo=$(paralelo)) $(if $(sem-ia),--sem-ia)

.PHONY: ajuda setup iniciar dev testar tipos checar avaliar senhas banco psql logs parar apagar-banco

ajuda: ## Mostra esta lista
	@awk -F ':.*## ' '/^[a-z-]+:.*## / { printf "  make %-14s %s\n", $$1, $$2 }' Makefile
	@printf '\nOpções do avaliar: casos=a,b  vezes=3  paralelo=4  sem-ia=1\nExemplo: make avaliar casos=quanto-devo vezes=3\n'

setup: $(DEPS) ## Prepara tudo: dependências, .env, banco e telas
	@npm run setup

iniciar: $(DEPS) .env banco $(TELAS) ## Sobe o sistema em http://localhost:4200 (faz o setup se faltar)
	@npm start

dev: $(DEPS) .env banco ## Sobe com recarga automática; telas em http://localhost:5180
	@npm run dev

testar: $(DEPS) .env banco ## Roda os testes
	@npm test

tipos: $(DEPS) ## Confere os tipos do TypeScript
	@npm run typecheck

checar: tipos testar ## Tipos e testes, para rodar antes do commit

avaliar: $(DEPS) .env banco ## Roda os evals com a IA salva no painel
	@npm run eval -- $(OPCOES_EVAL)

senhas: .env ## Mostra os acessos iniciais da equipe
	@sed -nE -e 's/^ADMIN_SENHA=/admin@associacao.local      /p' -e 's/^ATENDENTE_SENHA=/atendente@associacao.local  /p' .env
	@echo '(senhas iniciais; quem já trocou no painel usa a nova)'

banco: ## Sobe só o Postgres
	@docker compose up -d --wait

psql: banco ## Abre o banco no psql
	@docker compose exec postgres psql -U cobranca cobranca

logs: ## Acompanha o log do Postgres
	@docker compose logs -f --tail=50 postgres

parar: ## Para o Postgres e mantém os dados
	@docker compose stop

apagar-banco: ## Apaga o banco, com conversas e chave da IA (pede confirmação)
	@printf 'Isso apaga as conversas e a configuração da IA. Digite "apagar" para confirmar: '; \
	read resposta; \
	if [ "$$resposta" = apagar ]; then docker compose down -v; else echo 'Nada foi apagado.'; fi

$(DEPS): package.json package-lock.json
	npm install
	@touch $@

.env: | $(DEPS)
	@npm run setup

$(TELAS): $(FONTES_WEB) | $(DEPS)
	@npm run build
