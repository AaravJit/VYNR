#!/usr/bin/env sh
# Deploys the current checkout to the staging host, with a checked backup first
# and an automatic rollback to the previous image if the new one is not ready.
#
#   ./deploy.sh                 # deploy HEAD
#   ./deploy.sh rollback <tag>  # go back to an earlier image tag (see `docker image ls vynr-server`)
#
# Needs: Docker with the compose plugin, .env.staging next to this file, VYNR_DOMAIN set.
set -eu
cd "$(dirname "$0")"
: "${VYNR_DOMAIN:?set VYNR_DOMAIN (the staging host name, or localhost for a rehearsal)}"
[ -f .env.staging ] || { echo "Missing .env.staging (copy .env.staging.example)"; exit 1; }

compose() { docker compose --env-file /dev/null "$@"; }
current_tag() { docker inspect --format '{{ index .Config.Labels "vynr.tag" }}' vynr-staging-api-1 2>/dev/null || true; }
ready() {
  # Readiness through Caddy, so TLS and the proxy are checked too. -k only for the local CA in rehearsals.
  i=0
  while [ $i -lt 30 ]; do
    if curl -fsS ${CURL_INSECURE:+-k} "https://${VYNR_DOMAIN}:${VYNR_HTTPS_PORT:-443}/health/ready" >/dev/null 2>&1; then return 0; fi
    i=$((i + 1)); sleep 2
  done
  return 1
}

if [ "${1:-}" = "rollback" ]; then
  tag="${2:?usage: deploy.sh rollback <tag>}"
  echo "Rolling back to vynr-server:${tag}"
  VYNR_IMAGE_TAG="$tag" compose up -d --no-build api backup
  ready && echo "Rolled back and ready." || { echo "NOT READY after rollback. Restore a backup (README.md, Restore)."; exit 1; }
  exit 0
fi

previous="$(current_tag)"
tag="$(git rev-parse --short HEAD)"
# Uncommitted server changes get a unique tag, so a rollback never points at an overwritten image.
git diff --quiet HEAD -- ../../server || tag="${tag}-dirty-$(date +%s)"

if docker ps --format '{{.Names}}' | grep -q '^vynr-staging-api-1$'; then
  echo "Backing up before deploy"
  # A one-off container from the running image, so this works even if the backup service is stopped. A failed backup stops the deploy.
  VYNR_IMAGE_TAG="$previous" compose run --rm --no-deps -T --user root --entrypoint chown backup node:node /backups
  VYNR_IMAGE_TAG="$previous" compose run --rm --no-deps -T --entrypoint node backup scripts/backup.ts /backups "${BACKUP_KEEP_DAYS:-30}"
fi

echo "Building vynr-server:${tag}"
# DOCKER_BUILD_ARGS can add proxy settings or `--secret id=extra_ca,src=...` where a build needs them.
# shellcheck disable=SC2086
docker build ${DOCKER_BUILD_ARGS:-} --label "vynr.tag=${tag}" -t "vynr-server:${tag}" ../../server
VYNR_IMAGE_TAG="$tag" compose up -d

if ready; then
  echo "Deployed vynr-server:${tag} (previous: ${previous:-none})."
else
  echo "vynr-server:${tag} is not ready."
  if [ -n "$previous" ]; then
    echo "Rolling back to ${previous}"
    VYNR_IMAGE_TAG="$previous" compose up -d --no-build api backup
    ready && echo "Rolled back to ${previous}." || echo "Rollback is not ready either. Restore a backup."
  fi
  exit 1
fi
