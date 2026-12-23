#!/usr/bin/env bash
set -euo pipefail

TELEGRAM_TOKEN="${TELEGRAM_TOKEN:-}"
TELEGRAM_CHAT_ID="${TELEGRAM_CHAT_ID:-}"
BACKUP_STARTED_AT="$(date -Iseconds)"
RUN_DIR=""
UPLOAD_SUCCEEDED=false
SECRETS_INCLUDED=false

PATH="/root/.local/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin:${PATH:-}"
export PATH

notify_failure() {
  local exit_code="$?"
  local line_no="${BASH_LINENO[0]}"
  local cmd="${BASH_COMMAND}"

  echo "[backup] failed with exit code $exit_code at line $line_no: $cmd" >&2
  write_backup_status "FAILURE" "$exit_code" "$line_no" || true
  # Rotina com cópia externa que não chegou ao B2: o status próprio também registra a falha.
  if [ -n "$B2_URI" ] && [ "$UPLOAD_SUCCEEDED" != "true" ]; then
    write_offsite_status "FAILURE" "$exit_code" || true
  fi

  if [ -n "$TELEGRAM_TOKEN" ] && [ -n "$TELEGRAM_CHAT_ID" ]; then
    local host
    host="$(hostname)"

    local message
    message="❌ Falha no backup Filtrovali

Servidor: $host
Data: $(date '+%Y-%m-%d %H:%M:%S')
Linha: $line_no
Comando: $cmd
Exit code: $exit_code"

    curl -sS \
      -X POST "https://api.telegram.org/bot${TELEGRAM_TOKEN}/sendMessage" \
      -d "chat_id=${TELEGRAM_CHAT_ID}" \
      --data-urlencode "text=${message}" \
      >/dev/null || true
  fi

  exit "$exit_code"
}

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="${PROJECT_DIR:-$(dirname "$SCRIPT_DIR")}"
COMPOSE_FILE="${COMPOSE_FILE:-docker-compose.prod.yml}"
POSTGRES_SERVICE="${POSTGRES_SERVICE:-postgres}"
POSTGRES_DB="${POSTGRES_DB:-filtrovali}"
POSTGRES_USER="${POSTGRES_USER:-postgres}"
REPORTS_VOLUME="${REPORTS_VOLUME:-filtrovali_relatorios}"
CERTS_VOLUME="${CERTS_VOLUME:-filtrovali_certs}"
PROXY_VOLUME="${PROXY_VOLUME:-infra_proxy_data}"
BACKUP_ROOT="${BACKUP_ROOT:-/root/backups/filtrovali}"
BACKUP_LOCK_FILE="${BACKUP_LOCK_FILE:-$BACKUP_ROOT/backup-prod.lock}"
BACKUP_STATUS_FILE="${BACKUP_STATUS_FILE:-$BACKUP_ROOT/status/backup-latest.json}"
# Só as rotinas com B2_URI (diário e mensal) escrevem aqui; a cópia local não mexe.
OFFSITE_STATUS_FILE="${OFFSITE_STATUS_FILE:-$BACKUP_ROOT/status/offsite-latest.json}"
B2_DEST=""
BACKUP_LOCK_TIMEOUT_SECONDS="${BACKUP_LOCK_TIMEOUT_SECONDS:-0}"
INCLUDE_CERTS="${INCLUDE_CERTS:-true}"
INCLUDE_PROXY="${INCLUDE_PROXY:-true}"
INCLUDE_REPORTS="${INCLUDE_REPORTS:-true}"
B2_URI="${B2_URI:-}"
B2_BIN="${B2_BIN:-b2}"
LOCAL_BACKUP_KEEP="${LOCAL_BACKUP_KEEP:-}"
BACKUP_NICE_LEVEL="${BACKUP_NICE_LEVEL:-19}"
BACKUP_DOCKER_CPUS="${BACKUP_DOCKER_CPUS:-0.5}"
# Segredos (mesmo esquema do Omni): .env da produção cifrado com AES-256 e senha em arquivo.
# Sem a senha, o backup segue sem os segredos e registra "secretsIncluded": false.
INCLUDE_SECRETS="${INCLUDE_SECRETS:-true}"
SECRETS_PASSPHRASE_FILE="${SECRETS_PASSPHRASE_FILE:-/root/.config/filtroapp-backup/segredos.senha}"
# Obrigatório quando há senha; os extras entram só se existirem (caminhos relativos a PROJECT_DIR).
SECRETS_ENV_FILE="${SECRETS_ENV_FILE:-backend/.env.production}"
SECRETS_EXTRA_FILES="${SECRETS_EXTRA_FILES:-backend/.env.staging .env deploy/logs/.env}"

write_backup_status() {
  local status="$1"
  local exit_code="${2:-0}"
  local line_no="${3:-0}"
  local finished_at
  finished_at="$(date -Iseconds)"
  mkdir -p "$(dirname "$BACKUP_STATUS_FILE")"
  cat > "${BACKUP_STATUS_FILE}.tmp" <<EOF
{
  "kind": "backup",
  "status": "$status",
  "startedAt": "$BACKUP_STARTED_AT",
  "finishedAt": "$finished_at",
  "backupRoot": "$BACKUP_ROOT",
  "runDir": "$RUN_DIR",
  "includeReports": $INCLUDE_REPORTS,
  "includeCerts": $INCLUDE_CERTS,
  "includeProxy": $INCLUDE_PROXY,
  "secretsIncluded": $SECRETS_INCLUDED,
  "b2Configured": $(if [ -n "$B2_URI" ]; then echo true; else echo false; fi),
  "uploadSucceeded": $UPLOAD_SUCCEEDED,
  "exitCode": $exit_code,
  "line": $line_no
}
EOF
  mv "${BACKUP_STATUS_FILE}.tmp" "$BACKUP_STATUS_FILE"
}

write_offsite_status() {
  local status="$1"
  local exit_code="${2:-0}"
  local finished_at
  finished_at="$(date -Iseconds)"
  mkdir -p "$(dirname "$OFFSITE_STATUS_FILE")"
  cat > "${OFFSITE_STATUS_FILE}.tmp" <<EOF
{
  "kind": "backup-offsite",
  "status": "$status",
  "startedAt": "$BACKUP_STARTED_AT",
  "finishedAt": "$finished_at",
  "destination": "$B2_DEST",
  "runDir": "$RUN_DIR",
  "exitCode": $exit_code
}
EOF
  mv "${OFFSITE_STATUS_FILE}.tmp" "$OFFSITE_STATUS_FILE"
}

prune_local_backups() {
  local backup_root="$1"
  local keep="$2"

  if ! [[ "$keep" =~ ^[1-9][0-9]*$ ]]; then
    echo "[backup] LOCAL_BACKUP_KEEP must be a positive integer; got '$keep'" >&2
    return 1
  fi

  local backups=()
  mapfile -t backups < <(find "$backup_root" -mindepth 1 -maxdepth 1 -type d -name "20*" -printf "%f\n" | sort -r)

  local total="${#backups[@]}"
  if [ "$total" -le "$keep" ]; then
    echo "[backup] local retention: $total backup(s) found; keeping up to $keep"
    return 0
  fi

  echo "[backup] local retention: keeping newest $keep backup(s), deleting $((total - keep)) old backup(s)"

  local index=0
  local backup_name
  for backup_name in "${backups[@]}"; do
    index=$((index + 1))
    if [ "$index" -le "$keep" ]; then
      continue
    fi

    rm -rf "$backup_root/$backup_name"
  done
}

trap notify_failure ERR

mkdir -p "$BACKUP_ROOT"

if command -v flock >/dev/null 2>&1; then
  exec 9>"$BACKUP_LOCK_FILE"
  if ! flock -w "$BACKUP_LOCK_TIMEOUT_SECONDS" 9; then
    echo "[backup] another backup is already running; skipping this run"
    exit 0
  fi
else
  echo "[backup] flock not found, continuing without concurrency lock" >&2
fi

TIMESTAMP="$(date +%F-%H%M%S)"
RUN_DIR="$BACKUP_ROOT/$TIMESTAMP"

mkdir -p "$RUN_DIR"

cd "$PROJECT_DIR"

echo "[backup] dumping postgres database to $RUN_DIR"
docker compose -f "$COMPOSE_FILE" exec -T "$POSTGRES_SERVICE" pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" \
  | nice -n "$BACKUP_NICE_LEVEL" gzip -1 > "$RUN_DIR/postgres.sql.gz"

if [ "$INCLUDE_REPORTS" = "true" ]; then
  echo "[backup] archiving reports volume $REPORTS_VOLUME"
  docker run --rm --cpus "$BACKUP_DOCKER_CPUS" -v "${REPORTS_VOLUME}:/from:ro" -v "${RUN_DIR}:/backup" alpine sh -c "cd /from && tar -czf /backup/relatorios.tar.gz ."
else
  echo "[backup] skipping reports volume archive"
fi

if [ "$INCLUDE_CERTS" = "true" ]; then
  echo "[backup] archiving cert volume $CERTS_VOLUME"
  docker run --rm --cpus "$BACKUP_DOCKER_CPUS" -v "${CERTS_VOLUME}:/from:ro" -v "${RUN_DIR}:/backup" alpine sh -c "cd /from && tar -czf /backup/certs.tar.gz ."
fi

# Volume do infra-proxy (Caddy): guarda a chave da conta ACME e os certificados
# emitidos. Sem ele, um restore em servidor novo reemitiria tudo do zero e pode
# esbarrar no rate limit do Let's Encrypt.
if [ "$INCLUDE_PROXY" = "true" ]; then
  if docker volume inspect "$PROXY_VOLUME" >/dev/null 2>&1; then
    echo "[backup] archiving proxy volume $PROXY_VOLUME"
    docker run --rm --cpus "$BACKUP_DOCKER_CPUS" -v "${PROXY_VOLUME}:/from:ro" -v "${RUN_DIR}:/backup" alpine sh -c "cd /from && tar -czf /backup/proxy.tar.gz ."
  else
    # Nao criar o volume por engano: `docker run -v` criaria um vazio e o backup
    # ficaria com um arquivo inutil, dando falsa sensacao de cobertura.
    echo "[backup] proxy volume $PROXY_VOLUME not found, skipping" >&2
  fi
fi

if [ "$INCLUDE_SECRETS" = "true" ]; then
  if [ -s "$SECRETS_PASSPHRASE_FILE" ]; then
    [ -f "$SECRETS_ENV_FILE" ] || { echo "[backup] $SECRETS_ENV_FILE não encontrado; segredos não podem ser cifrados" >&2; false; }
    secret_files=("$SECRETS_ENV_FILE")
    for extra in $SECRETS_EXTRA_FILES; do
      if [ -f "$extra" ]; then secret_files+=("$extra"); fi
    done
    echo "[backup] encrypting secrets: ${secret_files[*]}"
    # umask só aqui: o resto do script mantém as permissões que o restore e o staging já esperam.
    (umask 077 && tar -czf - -- "${secret_files[@]}" \
      | openssl enc -aes-256-cbc -pbkdf2 -iter 200000 -salt -pass "file:$SECRETS_PASSPHRASE_FILE" \
      > "$RUN_DIR/segredos.tar.gz.enc")
    SECRETS_INCLUDED=true
  else
    echo "[backup] $SECRETS_PASSPHRASE_FILE ausente ou vazio: segredos NÃO incluídos" >&2
  fi
fi

(
  cd "$RUN_DIR"
  sha256sum ./* > SHA256SUMS
)

LATEST_LINK="$BACKUP_ROOT/latest"
rm -f "$LATEST_LINK"
ln -s "$RUN_DIR" "$LATEST_LINK"

if [ -n "$B2_URI" ]; then
  if command -v "$B2_BIN" >/dev/null 2>&1; then
    B2_DEST="${B2_URI%/}/$TIMESTAMP"
    echo "[backup] uploading to $B2_DEST"
    "$B2_BIN" sync "$RUN_DIR" "$B2_DEST"
    UPLOAD_SUCCEEDED=true
    write_offsite_status "SUCCESS" 0 || true
  else
    # Com B2_URI definido, ficar sem cópia externa é falha (status FAILURE + alerta),
    # não um aviso no log que o status de sucesso esconderia.
    echo "[backup] B2_URI definido, mas o comando '$B2_BIN' não existe; a cópia externa não foi feita" >&2
    false
  fi
fi

if [ -n "$LOCAL_BACKUP_KEEP" ]; then
  prune_local_backups "$BACKUP_ROOT" "$LOCAL_BACKUP_KEEP"
elif [ "$UPLOAD_SUCCEEDED" = "true" ]; then
  echo "[backup] removing local backups except latest"
  find "$BACKUP_ROOT" -mindepth 1 -maxdepth 1 -type d -name "20*" ! -path "$RUN_DIR" -exec rm -rf {} +
else
  echo "[backup] keeping local backups because remote upload did not complete"
fi

echo "[backup] done: $RUN_DIR"
write_backup_status "SUCCESS" 0 0 || true
