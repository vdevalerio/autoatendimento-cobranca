#!/bin/sh
# Mantém o motor rodando com o modelo que a plataforma escolheu, sem recriar o contêiner.
# Uso: vigiar.sh <tipo> <comando...>   o caminho do modelo entra como último argumento.
#   .ativo-<tipo>   escrito pela plataforma: "<versão> <arquivo>", ou vazio para não rodar nada
#   .estado-<tipo>  escrito aqui: "parado", "ligado <versão> <arquivo>" ou "falhou <versão> <arquivo>"
tipo=$1; shift
pasta=/modelos; filho=; atual=; quedas=0; desde=0

dizer() { printf '%s\n' "$1" > "$pasta/.estado-$tipo"; }
desligar() {
  [ -n "$filho" ] || return 0
  kill "$filho" 2>/dev/null
  for _ in 1 2 3 4 5 6 7 8; do kill -0 "$filho" 2>/dev/null || break; sleep 1; done
  kill -9 "$filho" 2>/dev/null; wait "$filho" 2>/dev/null; filho=
}
trap 'desligar; dizer parado; exit 0' TERM INT

dizer parado
while :; do
  quer=$(cat "$pasta/.ativo-$tipo" 2>/dev/null)
  if [ "$quer" != "$atual" ]; then desligar; atual=$quer; quedas=0; [ -n "$atual" ] || dizer parado; fi
  if [ -n "$filho" ] && ! kill -0 "$filho" 2>/dev/null; then
    wait "$filho"; filho=
    [ $(($(date +%s) - desde)) -gt 60 ] && quedas=0
    quedas=$((quedas + 1))
    [ "$quedas" -lt 3 ] || dizer "falhou $atual" # não insiste: espera a plataforma escolher de novo
  fi
  if [ -n "$atual" ] && [ -z "$filho" ] && [ "$quedas" -lt 3 ]; then
    "$@" "$pasta/${atual#* }" & filho=$!; desde=$(date +%s); dizer "ligado $atual"
  fi
  sleep 1 & wait $!
done
