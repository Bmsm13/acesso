#!/usr/bin/env bash
# Publica o worker.js no Worker "aviso-acesso" da Cloudflare, mantendo os secrets ja gravados.
# R2 privado bmsm-relatorios guarda os relatorios do diagnostico (relatorios/<PC>/<data>.txt).
# O Durable Object PCs guarda o ultimo "pronto" de cada PC para o painel local (a migracao v1, que cria a classe, foi aplicada uma vez em 07/12/2026;
# mudanca de classe exige "migrations":{"old_tag":"v1","new_tag":"v2",...} no metadata).
set -euo pipefail
source ~/Documentos/segredos-fora-do-vault/cloudflare-bmsm-uk.env
A="Authorization: Bearer $CF_TOKEN"; API=https://api.cloudflare.com/client/v4
ACC=$(curl -s -H "$A" "$API/zones?name=bmsm.uk" | python3 -c 'import sys,json;print(json.load(sys.stdin)["result"][0]["account"]["id"])')
cd "$(dirname "$0")"
curl -s -X PUT -H "$A" "$API/accounts/$ACC/workers/scripts/aviso-acesso" \
  -F 'metadata={"main_module":"worker.js","compatibility_date":"2026-11-01","keep_bindings":["secret_text"],"bindings":[{"type":"durable_object_namespace","name":"PCS","class_name":"PCs"},{"type":"r2_bucket","name":"RELATORIOS","bucket_name":"bmsm-relatorios"}]};type=application/json' \
  -F "worker.js=@worker.js;type=application/javascript+module" |
  python3 -c 'import sys,json;d=json.load(sys.stdin);print("publicado:",d["success"],d.get("errors") or "")'
