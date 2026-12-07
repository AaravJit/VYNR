# Prompt 5 report: production hardening and device readiness

Branch `claude/project-thread-u50xio` (draft PR #4), continued from bc71650 on
7 December 2026. Prompt 5 commits: 94982b5, 6854bb0, cb5d9b0, 636935a,
f92dcd1, plus the documentation and status commits that follow them. The
measured test counts and the exact source revision are in
`PROJECT_STATUS.json` (`npm run status:update`).

Nothing in this phase ran on a phone, a simulator, a deployed server or the
live Anthropic API. No native binary was compiled: the environment has no
macOS, and the Android SDK host (dl.google.com) is blocked. The staging stack
was rehearsed on local Docker only, with a local certificate authority and a
placeholder API key, then torn down.

## Verification levels

| Level | Meaning | Status in this phase |
| --- | --- | --- |
| Implemented | Code exists on the branch | All items below |
| Unit tested | Automated tests of the module | Yes, see the test files named per finding |
| Integration tested | Real HTTP server and SQLite in tests, or the local staging rehearsal | Claims, replay, feature gating, spend ceiling, staging kit |
| Native built | An iOS or Android binary compiled | **No.** Only `expo prebuild` and Hermes bundle exports |
| Device verified | Run on a physical phone | **No** |
| Live API verified | Real Anthropic call | **No** (no key) |
| Deployed | Running on a reachable host | **No** (local rehearsal only) |
| Production ready | All of the above, plus the owner's sign-off | **No** |

`PROJECT_STATUS.json` records these eight levels per feature, and
`test/projectStatus.test.ts` fails if any feature claims native, device, live
API, deployment or production status.

## Correction to the Prompt 4 report

The Prompt 4 report and my Prompt 4 summary said people, animals and bikes are
rejected on the phone before upload. That was wrong. The filter rejects only
confident ML Kit labels for food, plants, home goods and fashion, and shapes no
car has, such as a single standing person. Animals, bicycles, motorcycles,
groups of people and unlabelled objects pass it, and are left to the server's
recognition, which can answer "not a vehicle". The filter is a cost saver, not
vehicle detection. Details and tests: `docs/SCANNER_AUDIT.md`,
`test/scanner/objectFilter.test.ts`. `docs/PROMPT4_REPORT.md` now carries the
correction.

## Findings and fixes

| # | Finding | Fix | Regression tests |
| --- | --- | --- | --- |
| 1 | A lost claim response led to `409 already_claimed`, so the app never learned the reward | The server stores the receipt with the discovery. Repeating the same claim returns that receipt with `replayed: true` and pays nothing again | `server/test/hardening.test.ts` (idempotent receipt, two-process race), `test/economy/claims.test.ts` (lost response) |
| 2 | ClaimQueue races: a submit during a flush could be lost; a failing flush could drop claims; loading could run twice | Memoised load, a serial lock for queue writes, a flush rerun loop, and removal only of the claims the pass finished | `test/economy/claims.test.ts` (load race, submit during flush, failing flush, late attach). Three of these fail on the old code |
| 3 | Verified receipts were kept in memory only | App SQLite migration 3 (`pending_claims`, `discovery_receipts`). The receipt is saved before the pending claim is removed. On start the app flushes, then reconciles with `GET /v1/discoveries` | `test/economy/claims.test.ts` (restart, reconcile, SQLite round trip, legacy keychain migration) |
| 4 | The same photo could earn rewards again through a cached recognition, a second account, or after deleting the account | Server migration 3: `claimed_images` keyed by the photo hash with no account id, so it survives account deletion. A repeat claim gets `409 duplicate_image`. A failed claim does not use up the recognition | `server/test/hardening.test.ts` (same account, other account, after deletion, HTTP cache hit) |
| 5 | Reward path audit | Achievements, season tiers and scrapping each checked for double payment. All are idempotent | `server/test/hardening.test.ts` (reward path audit) |
| 6 | "Verified discovery" implied the player saw the car in person | Now "Confirmed discovery", with the caption "VYNR recognised this car in your photo. This confirms the car, not where or when you saw it." Share cards use the same wording | `test/ui/economy.test.tsx` |
| 7 | Account recovery | Investigated, not built. Recommended: a recovery code first, passkeys later, no email or phone required. Needs owner decisions | `docs/ACCOUNT_RECOVERY.md` |
| 8 | Production defaults exposed crates, market, seasons, subscriptions and social | Server `FEATURES` defaults to `economy`; the app defaults to `economy,sharing`. Disabled routes answer 404 with or without a token, and `/v1/config` publishes no crates or seasons when they are off | `server/test/hardening.test.ts` (private alpha defaults, disabled routes), `test/economy/api.test.ts`, `test/ui/economy.test.tsx` |
| 9 | A timed-out or unexpectedly failing provider call was settled at its partial cost | Settled at the worst case, so the $2 day and month ceilings hold even when the cost is unknown. The $2 limits are unchanged | `server/test/hardening.test.ts` (12 concurrent requests, 3 admitted; timeout; unexpected error; reservation kept after restart) |
| 10 | Missing UI tests | Showroom, season tier, achievements, customise, equip, collector account export and delete; scanner pauses the camera in the background | `test/ui/economy.test.tsx`, `test/ui/scanner.test.tsx` |
| 11 | Redaction failure paths untested | Every failure (module missing, detector throws, empty output, bad output) keeps the photo on the phone | `test/services/redactionDetector.test.ts` |
| 12 | Native configuration | Face ID permission removed from SecureStore config; Android blocks overlay and legacy storage permissions; prebuild passes with 38 autolinked modules | `docs/NATIVE_READINESS.md` |

## Deployment kit

`deploy/staging/` holds a Docker Compose stack: the API, Caddy for HTTPS, and
an hourly backup job, with SQLite on a persistent volume and secrets in an
`.env.staging` file that git ignores. `deploy.sh` takes a backup, builds a
tagged image, waits for readiness over HTTPS and rolls back on its own if the
new release is not ready. `restore.sh` restores a checked backup.

The local rehearsal confirmed: HTTPS health and readiness, HSTS, the operator
status route (404 without the token, 200 with it), a disabled market route
returning 404, data kept across restarts, backups passing `integrity_check`,
automatic rollback of a broken release, and a restore that removed an account
created after the backup. Nothing was deployed to a host. Choosing and paying
for a host is the owner's decision.

## Benchmark

`server/scripts/benchmark.ts` now takes a manifest that covers ten categories
(common, rare, similar generations, modified, night, partial, no vehicle,
unknown vehicle, duplicate, privacy) with coverage targets. `--check` validates
the manifest for free. A paid run is capped at $2 and stops before the worst
case would pass it. It reports accuracy, false positive and false negative
rates, latency, escalation rate, cost per discovery and the near-duplicate
replay rate. **No benchmark was run** and no images were collected: the photos
must be licensed or taken by the owner, and a run needs the API key. See
`docs/BENCHMARK.md` and `docs/benchmark-manifest.template.json`.

## Verification run

Measured on this branch before the final status commit (exact counts are in
`PROJECT_STATUS.json`):

- `npm run verify`: app type check, lint, Jest; server type check and
  `node:test`. All passed.
- `EXPO_OFFLINE=1 npm run export:check`: iOS and Android Hermes bundles built.
- Economy simulation, 90 days, 240 players, seed 1: all invariants hold.
- `npm audit`: server 0. App: 22 moderate (20 in production dependencies,
  from `glob` and `minimatch` pulled in by Expo tooling). No fix without a
  breaking upgrade.
- Secret scan of the Prompt 5 diff: clean.

## Remaining defects and limits

- Replay protection uses an exact photo hash. A re-encoded, cropped or
  re-shot copy of a photo is not caught. The benchmark measures this
  (`nearDuplicateReplayRate`) once there is a dataset.
- No account recovery. Reinstalling the app loses the collector account.
- Wishlist, watchlist and provenance screens have no UI tests yet.
- Equipped cosmetics are stored but not drawn in the garage or scanner.
- On Android, ML Kit may download its face model on first use. Until it
  arrives, redaction fails closed and nothing is uploaded. This needs a device
  check.
- `android.allowBackup` is still true, so Google backup includes the garage
  database. The owner may prefer false.
- The 20 moderate audit findings listed above.
- No native build, device run, live API call or deployment yet.

## Owner actions

1. Review and keep PR #4 as a draft until the device script below passes. Do not merge before then.
2. Choose a staging host and domain, and provide the Anthropic API key there (not in the repo).
3. Run an EAS development build (`docs/NATIVE_READINESS.md`), which needs an Expo account and Apple and Google developer accounts.
4. Decide on account recovery (`docs/ACCOUNT_RECOVERY.md`) and on `allowBackup`.
5. Collect or license benchmark photos, then run `node server/scripts/benchmark.ts --check` and a capped run.
6. Review the protected paths changed in this PR: `server/Dockerfile`, the server spend settlement in `server/src/app.ts`, and the feature defaults in `server/src/config.ts`.

## Device test script (Prompt 5 additions)

Run on a development build on a physical iPhone and Android phone, against
staging:

1. **Claim survives a kill.** Register a discovery, and force-quit the app
   while "Confirming with VYNR…" shows. Reopen: the reveal must show
   "Confirmed discovery #n" once, and the wallet must have been paid once.
2. **Airplane mode.** Register a discovery offline. It stays pending. Turn the
   network back on and return to the app: it confirms once.
3. **Duplicate photo.** Scan the same printed photo or screen twice, and on a
   second phone. The second claim must say the photo was already used and
   pay nothing.
4. **Private alpha hub.** With default flags, the economy hub shows no crates,
   market, season, Black or customise. Achievements and the collector account
   are shown.
5. **Backgrounding.** Leave the scanner open, go to the home screen and
   return. The camera must stop in the background and resume.
6. **Redaction limits.** Photograph cars with faces and plates at night, at
   steep angles and at small sizes. Check that every visible face and plate
   is pixelated before upload; record misses.
7. **Denied camera.** Deny the camera permission, then recover from Settings.
8. **Android first run without network.** Confirm redaction fails closed
   (nothing uploaded) until the ML Kit face model is available.

## Reproduction

```sh
npm ci && npm --prefix server ci
npm run verify
EXPO_OFFLINE=1 npm run export:check
cd server && node scripts/simulate-economy.ts 90 240 1
node scripts/benchmark.ts --check ../docs/benchmark-manifest.template.json
# Staging rehearsal: deploy/staging/README.md
```
