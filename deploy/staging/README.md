# Private staging deployment

A single small host runs three containers:

- `api`: the VYNR server, with persistent SQLite in the `data` volume.
- `caddy`: HTTPS with automatic certificates.
- `backup`: a checked backup every hour into the `backups` volume.

Nothing here has been deployed to a real host. Choosing and paying for a host,
a domain and an Anthropic key are the owner's decisions.

## What you need

- A Linux VM with Docker and the compose plugin. The smallest paid size from
  any provider is enough, for example 1 vCPU, 1 GB RAM and a 10 GB disk.
- A DNS name pointing at the VM, for example `staging.example.com`, with ports
  80 and 443 open. Caddy needs both ports to obtain the certificate.
- An Anthropic API key with a workspace spend limit set in the console.

## First deploy

```bash
git clone <repo> && cd vynr/deploy/staging
cp .env.staging.example .env.staging
chmod 600 .env.staging      # then fill it in on the host only
export VYNR_DOMAIN=staging.example.com
./deploy.sh
```

`deploy.sh` does four things:

1. If a version is already running, it takes a checked backup. A failed backup stops the deploy.
2. It builds an image tagged with the git commit.
3. It starts the stack.
4. It waits for `GET /health/ready` through HTTPS. If the new version is not ready, it rolls back to the previous image automatically.

## Configuration and secrets

- Secrets live only in `.env.staging` on the host. That file is git-ignored.
- `FEATURES=economy` is the private-alpha default. Add `crates`, `marketplace`, `seasons`, `social` or `subscriptions` only with the owner's approval.
- The server refuses to start in these cases:
  - `DAILY_SPEND_LIMIT_USD` is above 2 without `SPEND_LIMIT_OWNER_APPROVED=yes`.
  - `OPS_TOKEN` is shorter than 32 characters.
  - The state files are in memory.
  - `TRUST_PROXY` is unset.
- `TRUST_PROXY=1` is safe here because Caddy is the only way in and it sets `X-Forwarded-For`.

## Checks

| Check | How |
| --- | --- |
| Liveness | `curl https://$VYNR_DOMAIN/health` |
| Readiness (both databases, economy invariants) | `curl https://$VYNR_DOMAIN/health/ready` |
| Operator metrics (spend, latency, escalations, invariants) | `curl -H "Authorization: Bearer $OPS_TOKEN" https://$VYNR_DOMAIN/v1/ops/status` (404 without the token) |
| Disabled features | `curl https://$VYNR_DOMAIN/v1/market/listings` returns 404 `feature_disabled` |

Point a free uptime monitor at `/health/ready`.

## Backups

- The `backup` container runs `scripts/backup.ts` every hour. It copies both databases with `VACUUM INTO` and runs `PRAGMA integrity_check` on each copy. Copies older than 30 days are pruned.
- `BACKUP FAILED` in `docker compose logs backup` needs attention.
- Copy the `backups` volume off the host as well, for example a nightly `docker run --rm -v vynr-staging_backups:/b alpine tar c /b` to object storage. A volume on the same disk does not survive the disk.

## Restore

```bash
./restore.sh list
./restore.sh vynr-economy-<time>.sqlite [vynr-state-<time>.sqlite]
```

`restore.sh` restores in four steps:

1. It stops the API and the backup job.
2. It replaces the database files, removing the old WAL and SHM files.
3. It starts both again.
4. It waits for readiness.

Writes made after the backup are lost.

## Rollback

```bash
docker image ls vynr-server          # tags are git commits
./deploy.sh rollback <tag>
```

Migrations only move forward, and the server skips versions it already applied, so an older image starts on a newer database. That is safe only when the newer migrations just add nullable columns or new tables, as migration 3 does. Check this for each new migration before relying on an image-only rollback. Otherwise, or to return to the exact earlier state, restore the backup that `deploy.sh` took before the release, then roll back the image.

## Cost controls in this setup

- The $2 daily and $50 monthly ceilings. Each call reserves its worst case before it runs. Timed-out and aborted calls are settled at the worst case.
- Per-install and per-IP limits, and the global daily request budget.
- The 24-hour duplicate-photo cache.
- The workspace spend limit in the Anthropic console, as the outer ceiling.

## Rehearsal record (7 December 2026)

The stack was rehearsed in the cloud build environment with Docker 29.9.3 and Compose 5.7.1. It used `VYNR_DOMAIN=localhost` (Caddy's local CA), ports 8080/8443, and a placeholder API key, so no recognition call was made. These steps were observed:

1. `deploy.sh` built the image and started the stack.
2. HTTPS `/health` and `/health/ready` returned ok. HSTS and `nosniff` headers were present.
3. `/v1/ops/status` returned 404 without the token and 200 with it, showing spend against the $2 and $50 ceilings.
4. `/v1/market/listings` returned 404 (`feature_disabled`).
5. An account made through HTTPS still worked after `docker compose restart api`.
6. The first backup failed because the backups volume was owned by root. This is fixed: the image creates `/backups` for the `node` user, and `deploy.sh` fixes the ownership of older volumes. After the fix, pre-deploy and hourly backups passed `integrity_check`.
7. A deliberately broken release (the server threw at startup) was not ready. `deploy.sh` rolled back to the previous image automatically, and the earlier account still worked.
8. `restore.sh` restored an economy backup. An account created after that backup returned 401, an account from before it returned 200, and the server was ready.

This was not checked:

- A real domain and Let's Encrypt certificate.
- A real host.
- Off-host backup copies.
- Live recognition.
