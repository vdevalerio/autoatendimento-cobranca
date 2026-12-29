# Atalhos para o dia a dia. Tudo aqui chama os scripts do package.json, que também funcionam sem o make.
.DEFAULT_GOAL := ajuda
.NOTPARALLEL:
MAKEFLAGS += --no-print-directory

DEPS := node_modules/.package-lock.json
TELAS := web/dist/index.html
FONTES_WEB := web/index.html web/vite.config.ts $(shell find web/src -type f)

# Opções do "make avaliar"
OPCOES_EVAL := $(if $(casos),--casos=$(casos)) $(if $(vezes),--vezes=$(vezes)) $(if $(paralelo),--paralelo=$(paralelo)) $(if $(etapas),--etapas=$(etapas)) $(if $(sem-ia),--sem-ia)

.PHONY: ajuda setup iniciar dev testar tipos checar avaliar modelo-local audio-local senhas banco psql logs parar apagar-banco

ajuda: ## Mostra esta lista
	@awk -F ':.*## ' '/^[a-z-]+:.*## / { printf "  make %-14s %s\n", $$1, $$2 }' Makefile
	@printf '\nOpções do avaliar: casos=a,b  vezes=3  paralelo=4  etapas=regras,local,api  sem-ia=1\nExemplo: make avaliar casos=quanto-devo vezes=3\n'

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

modelo ?= qwen3:4b-instruct
GPU := $(shell docker info --format '{{json .Runtimes}}' 2>/dev/null | grep -q nvidia && echo -f docker-compose.gpu.yml)
modelo-local: ## Baixa e liga o modelo local (2,5 GB); depois ative no painel
	@docker compose -f docker-compose.yml $(GPU) --profile local up -d ollama
	@until docker compose --profile local exec ollama ollama list >/dev/null 2>&1; do sleep 1; done
	@docker compose --profile local exec ollama ollama pull $(modelo)
	@echo 'Pronto. No painel, em Inteligência artificial, ligue "Modelo local" e teste.'

voz ?= Systran/faster-whisper-small
audio-local: ## Baixa e liga a transcrição de áudio local; depois ative no painel
	@docker compose --profile audio run --rm --no-deps -T -e HF_HUB_OFFLINE=0 --entrypoint /home/ubuntu/speaches/.venv/bin/python audio -c "from huggingface_hub import snapshot_download as b; b('$(voz)')" || { echo 'O modelo de voz não baixou. Confira se os contêineres do Docker têm acesso à internet.'; exit 1; }
	@docker compose --profile audio up -d audio
	@for i in $$(seq 90); do curl -sf http://127.0.0.1:8000/health >/dev/null && exit 0; sleep 1; done; echo 'O serviço de áudio não subiu. Veja: docker compose --profile audio logs audio'; exit 1
	@echo 'Pronto. No painel, em Inteligência artificial, ligue o áudio no servidor local e teste.'

senhas: .env ## Mostra os acessos iniciais da equipe
	@sed -nE -e 's/^ADMIN_SENHA=/admin@associacao.local      /p' -e 's/^ATENDENTE_SENHA=/atendente@associacao.local  /p' .env
	@echo '(senhas iniciais; quem já trocou no painel usa a nova)'

banco: ## Sobe só o Postgres
	@docker compose up -d --wait postgres

psql: banco ## Abre o banco no psql
	@docker compose exec postgres psql -U cobranca cobranca

logs: ## Acompanha o log do Postgres
	@docker compose logs -f --tail=50 postgres

parar: ## Para o Postgres e os modelos locais, sem apagar nada
	@docker compose --profile local --profile audio stop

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
