#!/usr/bin/env bash
# F6.5 (§14/§15.3) — teste REAL de backup/restauração com RTO medido.
#
# Procedimento de recuperação verificado aqui (o mesmo do runbook go-live):
#   1. dump lógico consistente do banco de origem (scripts/backup-restore.mjs);
#   2. provisionamento de um banco ISOLADO (derruba e recria serena_restore_test);
#   3. schema pelo migrator (o caminho testado no CI — nada de DDL artesanal);
#   4. carga do dump (todas as linhas, FK em ordem, sequences religadas);
#   5. verificação: contagens de linhas origem × restaurado + migrator sem
#      pendências (re-executar `migrate` no restaurado = "Nada a migrar").
#
# RTO = tempo dos passos 2–5 (a recuperação começa de um banco que não existe;
# o dump em si é janela de backup, medido à parte). RPO do dump lógico = 0
# (snapshot consistente de uma transação); em produção o RPO efetivo é o
# intervalo entre backups — ver runbook.
#
# Uso:  scripts/backup-restore-test.sh
# Env:  BACKUP_SOURCE_URL (default: serena no PG embutido :54329)
#       BACKUP_TARGET_URL (default: serena_restore_test no mesmo host)
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
REPO="$(dirname "$HERE")"
API_DIR="$REPO/apps/api"
TSX="$API_DIR/node_modules/.bin/tsx"
ARTIFACTS="$REPO/.backup-test"

SOURCE_URL="${BACKUP_SOURCE_URL:-postgres://serena:serena@127.0.0.1:54329/serena}"
TARGET_URL="${BACKUP_TARGET_URL:-postgres://serena:serena@127.0.0.1:54329/serena_restore_test}"
DUMP_FILE="$ARTIFACTS/serena-logical.sql"

[ -x "$TSX" ] || { echo "!! tsx não encontrado — rode pnpm install" >&2; exit 1; }
mkdir -p "$ARTIFACTS"

step() { printf '\n== %s\n' "$1"; }
ms() { python3 -c "import sys; print(f'{int(sys.argv[1]):,} ms')" "$1"; }

step "0. Origem alcançável ($SOURCE_URL)"
node "$HERE/backup-restore.mjs" counts --url "$SOURCE_URL" > "$ARTIFACTS/source-counts.json"
SRC_TABLES=$(python3 -c "import json;d=json.load(open('$ARTIFACTS/source-counts.json'));print(len(d))")
SRC_ROWS=$(python3 -c "import json;d=json.load(open('$ARTIFACTS/source-counts.json'));print(sum(d.values()))")
echo "   origem: $SRC_TABLES tabelas, $SRC_ROWS linhas"

step "1. Dump lógico consistente (janela de backup)"
DUMP_T0=$(date +%s%3N)
node "$HERE/backup-restore.mjs" dump --url "$SOURCE_URL" --file "$DUMP_FILE"
DUMP_T1=$(date +%s%3N)
echo "   janela de backup: $(ms $((DUMP_T1 - DUMP_T0))) · arquivo: $(du -h "$DUMP_FILE" | cut -f1)"

step "2–5. Restauração em banco isolado ($TARGET_URL) — RTO começa aqui"
RTO_T0=$(date +%s%3N)

node "$HERE/backup-restore.mjs" recreate --url "$TARGET_URL"

( cd "$API_DIR" && DATABASE_URL="$TARGET_URL" "$TSX" --env-file-if-exists=.env \
    src/platform/cli/migrate.ts )

node "$HERE/backup-restore.mjs" load --url "$TARGET_URL" --file "$DUMP_FILE"

node "$HERE/backup-restore.mjs" counts --url "$TARGET_URL" > "$ARTIFACTS/target-counts.json"

# Migrator de novo no restaurado: "Nada a migrar" prova schema/estado sem pendência.
MIGRATE_AGAIN=$( cd "$API_DIR" && DATABASE_URL="$TARGET_URL" "$TSX" --env-file-if-exists=.env \
  src/platform/cli/migrate.ts 2>&1 )
echo "   migrate re-executado no restaurado: $MIGRATE_AGAIN"
grep -q "Nada a migrar" <<<"$MIGRATE_AGAIN" \
  || { echo "!! migrator apontou pendências no banco restaurado" >&2; exit 1; }

RTO_T1=$(date +%s%3N)

step "Verificação: contagens origem × restaurado"
if DIFF=$(python3 - "$ARTIFACTS/source-counts.json" "$ARTIFACTS/target-counts.json" <<'PY'
import json, sys
src = json.load(open(sys.argv[1]))
dst = json.load(open(sys.argv[2]))
diff = {k: (src.get(k, 0), dst.get(k, 0)) for k in sorted(set(src) | set(dst)) if src.get(k, 0) != dst.get(k, 0)}
print(json.dumps(diff))
PY
); then true; fi
if [ "$DIFF" = "{}" ]; then
  TGT_TABLES=$(python3 -c "import json;d=json.load(open('$ARTIFACTS/target-counts.json'));print(len(d))")
  TGT_ROWS=$(python3 -c "import json;d=json.load(open('$ARTIFACTS/target-counts.json'));print(sum(d.values()))")
  echo "   OK — $TGT_TABLES/$SRC_TABLES tabelas, $TGT_ROWS/$SRC_ROWS linhas idênticas"
else
  echo "!! divergência de contagens: $DIFF" >&2
  exit 1
fi

step "Resultado"
echo "   RTO (banco vazio → restaurado e verificado): $(ms $((RTO_T1 - RTO_T0)))"
echo "   RPO do dump lógico: 0 (snapshot consistente); em produção = intervalo entre backups"
echo "   artefatos: $DUMP_FILE (retenção conforme política do runbook)"
echo ">> Restauração de backup: SUCESSO"
