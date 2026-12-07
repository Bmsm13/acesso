#!/usr/bin/env bash
# Acrescenta um script na opcao 6 do kit.  Uso: ./terceiro.sh "Nome" "o que faz" "url"
# Aceita tambem o comando inteiro: ./terceiro.sh "Nome" "o que faz" "irm https://x/y | iex"
set -euo pipefail
cd "$(dirname "$0")"
[ $# -eq 3 ] || { echo 'uso: ./terceiro.sh "Nome" "o que faz" "url"'; exit 1; }
nome=$1; desc=$2
url=$(grep -oE 'https?://[^ "|]+' <<<"$3" | head -1 || true)
[ -n "$url" ] || { echo "nao achei uma url em: $3"; exit 1; }
case "$nome$desc" in *'|'*) echo 'nome e descricao nao podem ter |'; exit 1;; esac
grep -qF "| $url" terceiros.txt && { echo "ja esta na lista: $url"; exit 1; }
# a url precisa responder com texto de script, nao com pagina HTML
tipo=$(curl -sL -o /dev/null -w '%{http_code} %{content_type}' --max-time 20 "$url")
echo "resposta: $tipo"
case "$tipo" in 200\ text/html*) echo 'a url devolve uma pagina HTML, nao um script'; exit 1;; 200*) ;; *) echo 'a url nao respondeu 200'; exit 1;; esac
echo "$nome | $desc | $url" >> terceiros.txt
git add terceiros.txt
git commit -qm "terceiros: $nome"
git push -q origin main
echo "ok: '$nome' entrou na opcao 6 (aparece no kit em ate ~5 min, cache do GitHub)"
