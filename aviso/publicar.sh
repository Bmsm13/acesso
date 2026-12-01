#!/usr/bin/env bash
# Publica o worker.js no Worker "aviso-acesso" da Cloudflare, mantendo os secrets ja gravados.
set -euo pipefail
source ~/Documentos/segredos-fora-do-vault/cloudflare-bmsm-uk.env
A="Authorization: Bearer $CF_TOKEN"; API=https://api.cloudflare.com/client/v4
ACC=$(curl -s -H "$A" "$API/zones?name=bmsm.uk" | python3 -c 'import sys,json;print(json.load(sys.stdin)["result"][0]["account"]["id"])')
cd "$(dirname "$0")"
curl -s -X PUT -H "$A" "$API/accounts/$ACC/workers/scripts/aviso-acesso" \
  -F 'metadata={"main_module":"worker.js","compatibility_date":"2026-11-01","keep_bindings":["secret_text"]};type=application/json' \
  -F "worker.js=@worker.js;type=application/javascript+module" |
  python3 -c 'import sys,json;d=json.load(sys.stdin);print("publicado:",d["success"],d.get("errors") or "")'
