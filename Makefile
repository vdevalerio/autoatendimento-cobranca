# Atalhos para o dia a dia. Tudo aqui chama os scripts do package.json, que também funcionam sem o make.
.DEFAULT_GOAL := ajuda
.NOTPARALLEL:
MAKEFLAGS += --no-print-directory

DEPS := node_modules/.package-lock.json
TELAS := web/dist/index.html
FONTES_WEB := web/index.html web/vite.config.ts $(shell find web/src -type f)

# Opções do "make avaliar"
OPCOES_EVAL := $(if $(casos),--casos=$(casos)) $(if $(vezes),--vezes=$(vezes)) $(if $(paralelo),--paralelo=$(paralelo)) $(if $(etapas),--etapas=$(etapas)) $(if $(sem-ia),--sem-ia) $(if $(prova),--prova)
# Opções do "make carga"
OPCOES_CARGA := $(if $(conversas),--conversas=$(conversas)) $(if $(atendentes),--atendentes=$(atendentes)) $(if $(chegada),--chegada=$(chegada))

.PHONY: ajuda setup iniciar dev testar tipos checar avaliar carga motores senhas banco psql logs parar apagar-banco

ajuda: ## Mostra esta lista
	@awk -F ':.*## ' '/^[a-z-]+:.*## / { printf "  make %-14s %s\n", $$1, $$2 }' Makefile
	@printf '\nOpções do avaliar: casos=a,b  vezes=3  paralelo=4  etapas=regras,local,api  sem-ia=1  prova=1\nOpções do carga: conversas=200  atendentes=8  chegada=10 (segundos)\nExemplo: make avaliar casos=quanto-devo vezes=3\n'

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

carga: $(DEPS) .env banco ## Teste de carga com atendentes disputando a fila (sem IA)
	@npm run carga -- $(OPCOES_CARGA)

motores: ## Liga os motores dos modelos locais (o iniciar já faz isso)
	@npm run motores

senhas: .env ## Mostra os acessos iniciais da equipe
	@sed -nE -e 's/^ADMIN_SENHA=/admin@associacao.local      /p' -e 's/^ATENDENTE_SENHA=/atendente@associacao.local  /p' .env
	@echo '(senhas iniciais; quem já trocou no painel usa a nova)'

banco: ## Sobe só o Postgres
	@docker compose up -d --wait postgres

psql: banco ## Abre o banco no psql
	@docker compose exec postgres psql -U cobranca cobranca

logs: ## Acompanha o log do Postgres e dos motores
	@docker compose --profile motores logs -f --tail=50

parar: ## Para o Postgres e os motores, sem apagar nada
	@docker compose --profile motores stop

apagar-banco: ## Apaga o banco, com conversas e chave da IA (pede confirmação)
	@printf 'Isso apaga as conversas e a configuração da IA. Digite "apagar" para confirmar: '; \
	read resposta; \
	if [ "$$resposta" = apagar ]; then docker compose rm -sfv postgres && docker volume rm autoatendimento-cobranca_dados; else echo 'Nada foi apagado.'; fi

$(DEPS): package.json package-lock.json
	npm install
	@touch $@

.env: | $(DEPS)
	@npm run setup

$(TELAS): $(FONTES_WEB) | $(DEPS)
	@npm run build
