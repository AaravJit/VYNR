#!/usr/bin/env sh
# Restores the economy database (and optionally the quota/spend database) from
# checked backups in the backups volume, then checks readiness.
#
#   ./restore.sh list
#   ./restore.sh <vynr-economy-...sqlite> [vynr-state-...sqlite]
#
# Writes made after the backup was taken are lost. Take a fresh backup first if
# the current data might still be needed (deploy.sh does this before deploys).
set -eu
cd "$(dirname "$0")"
: "${VYNR_DOMAIN:?set VYNR_DOMAIN}"
compose() { docker compose --env-file /dev/null "$@"; }
# Use the image that is deployed now (deploy.sh labels it); override with VYNR_IMAGE_TAG.
VYNR_IMAGE_TAG="${VYNR_IMAGE_TAG:-$(docker inspect --format '{{ index .Config.Labels "vynr.tag" }}' vynr-staging-api-1 2>/dev/null || true)}"
: "${VYNR_IMAGE_TAG:?could not find the deployed image tag; set VYNR_IMAGE_TAG}"
export VYNR_IMAGE_TAG

if [ "${1:-}" = "list" ]; then
  compose run --rm --no-deps -T --entrypoint ls backup -1 /backups
  exit 0
fi
economy="${1:?usage: restore.sh <economy-backup> [state-backup]}"
state="${2:-}"
case "$economy$state" in */*|*..*) echo "Give file names from 'restore.sh list', not paths."; exit 1 ;; esac

echo "Stopping the API and backup job"
compose stop api backup
copy() {
  # $1 backup file, $2 live database. The WAL and SHM files belong to the old database and must go.
  compose run --rm --no-deps -T --user root --entrypoint sh backup -c \
    "test -f /backups/$1 && cp /backups/$1 $2.restoring && mv $2.restoring $2 && rm -f $2-wal $2-shm && chown node:node $2"
}
copy "$economy" /app/data/vynr-economy.sqlite
[ -n "$state" ] && copy "$state" /app/data/vynr-state.sqlite
compose start api backup

i=0
until curl -fsS ${CURL_INSECURE:+-k} "https://${VYNR_DOMAIN}:${VYNR_HTTPS_PORT:-443}/health/ready" >/dev/null 2>&1; do
  i=$((i + 1)); [ $i -ge 30 ] && { echo "NOT READY after restore"; exit 1; }; sleep 2
done
echo "Restored and ready."
