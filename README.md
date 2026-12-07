# VYNR

VYNR is a camera-first car-spotting and collection game for iOS and Android. Point the phone at a car on the street; VYNR finds it in the frame, blurs faces and plates on the phone, identifies the make, model and generation, and lets you register the discovery, earn progression, and share a card of it.

> **AI Agent Handoff — Read This First** is [the last section of this file](#ai-agent-handoff--read-this-first). Machine-readable status: [`PROJECT_STATUS.json`](PROJECT_STATUS.json) (schema: [`docs/project-status.schema.json`](docs/project-status.schema.json)).

## Project overview

| | |
| --- | --- |
| **Product** | A premium automotive intelligence and collection app with subtle open-world game influences. Original brand, original art, original sounds. |
| **Vision** | Turn everyday streets into a collection: every real car you spot becomes a confirmed discovery, with honest vehicle facts and clearly fictional game flavour. |
| **Audience** | Car enthusiasts and casual spotters, 13+, who enjoy collecting and sharing finds. |
| **Core loop** | Open app → point camera at a vehicle → automatic recognition → discovery reveal → register vehicle → earn progression → share discovery → continue scanning. |
| **Platforms** | iOS and Android (Expo / React Native). A web build exists only for previews. |
| **Phase** | Private alpha hardening. The code is ready for a device-testable private alpha. **Nothing has run on a physical device, against the live AI API, or on deployed infrastructure.** |

VYNR never provides real vehicle security information. Tracker and alarm "intel" is procedurally generated game flavour, labelled as simulated, and identical across cars with the same seed (see [docs/INTEL.md](docs/INTEL.md)). It never reads plates and never interacts with vehicles.

## Current project status

| Item | State |
| --- | --- |
| Last verified update | 7 December 2026 |
| Active development branch | `claude/project-thread-u50xio` (Prompts 4 and 5; contains all of `integration/prompt3`) |
| Latest relevant commit | See `sourceRevision` in [`PROJECT_STATUS.json`](PROJECT_STATUS.json) (written by `npm run status:update` from the commit the tests ran on) |
| Native build compiled | **No** (`expo prebuild` passes; the Android SDK is not downloadable here and iOS needs macOS) |
| Tested on physical devices | **No** |
| Production recognition tested | **No** (no API key has been provided; only a fake provider has been exercised) |
| Backend deployed | **No** (a private staging kit in `deploy/staging/` was rehearsed locally in Docker only) |
| App published (App Store, Play, TestFlight, internal testing) | **No** |

### Pull requests

| PR | Branch → base | State | Purpose |
| --- | --- | --- | --- |
| #1 | `vynr-mvp` → `main` | Open, superseded | Original MVP. Frozen; carried into #3. |
| #2 | `claude/project-thread-vo32rz` → `vynr-mvp` | Draft, superseded | Phase 2 (design, specs, redaction, cost controls). Frozen; base of #3. |
| #3 | `integration/prompt3` → `main` | Draft, superseded | Prompt 3: live scanning and the server economy. Fully contained in the Prompt 4 PR. |
| #4 | `claude/project-thread-u50xio` → `main` | Draft | Everything in #3 plus Prompt 4 (client economy, server-confirmed discoveries, share cards, ops, this README) and Prompt 5 (private-alpha hardening). |
| #5 | `claude/docs-status-u50xio` → `main` | Draft | Only `README.md` and `PROJECT_STATUS.json`, so `main` describes the real state before the integration is approved. |

Nothing is merged into `main`. Merging is the owner's decision.

## Feature inventory

Status terms: Not started · In development · Backend only · Client only · Implemented · Automated tests passed · Physical device verified · Production verified · Blocked · Deferred. "Backend only" in the verification column means the server side is tested but the client screen has no automated UI test. **No feature is device or production verified yet.**

**Private alpha defaults.** The server's `FEATURES` defaults to `economy`, and the app's `EXPO_PUBLIC_FEATURES` defaults to `economy,sharing`. Crates, the showroom, the market, seasons, public social features and subscriptions are off. The API refuses them with `404 feature_disabled` even to direct requests, until the owner enables them.

| Feature | Implementation status | Verification status | Relevant files | Remaining work |
| --- | --- | --- | --- | --- |
| Automatic live scanner (no shutter) | Implemented | Automated tests passed | `src/scanner/`, `src/app/(tabs)/index.tsx` | Run on a physical iPhone and Android phone; tune DEFAULT_LIVE_SCAN_CONFIG from measured cloud calls per discovery, heat and battery. |
| On-device pre-filter for obvious non-vehicles (not vehicle detection) | Implemented | Automated tests passed | `src/scanner/objectDetector.ts` | It does not detect vehicles: animals, bicycles, motorcycles and groups of people pass it (docs/SCANNER_AUDIT.md). A licensed on-device vehicle classifier would cut wasted calls; needs device testing. |
| Face and plate pixelation before upload (fail closed) | Implemented | Automated tests passed | `src/services/redaction.ts`, `src/services/imageService.ts`, `src/recognition/gated.ts` | Measure redaction recall on real street photos in a development build. |
| Cloud recognition (Claude Haiku 5.5 with Sonnet 5.5 escalation) | Implemented | Automated tests passed | `server/src/providers/`, `server/src/app.ts` | Never called against the live API. Needs an API key on a deployed server, then the benchmark. |
| Spend ceilings ($2/day), rate limits, duplicate cache | Implemented | Automated tests passed | `server/src/store.ts`, `server/src/app.ts`, `server/src/ops.ts` | Watch real spend through /v1/ops/status after deployment. |
| Discovery reveal with rarity-specific motion, sound and haptics | Implemented | Automated tests passed | `src/app/discovery/[encounterId].tsx`, `src/domain/feedback.ts` | Judge the feel on a device; reduce-motion path is covered by code, not by a device check. |
| Anonymous collector account with keychain/keystore token (flag `economy`) | Implemented | Automated tests passed | `src/economy/account.ts`, `src/economy/runtime.ts` | Verify expo-secure-store on devices. No account recovery: a lost token means a new account (documented). |
| Server-confirmed discovery claims (idempotent, photo-replay resistant) (flag `economy`) | Implemented | Automated tests passed | `src/economy/claims.ts`, `server/src/economy/store.ts`, `server/test/hardening.test.ts`, `test/economy/claims.test.ts` | Run against a deployed server on a phone. Confirms the car in a photo, not an in-person sighting. Near-duplicate photos (re-encoded or re-photographed) are not caught by the byte hash; measure with the benchmark. |
| Discovery share cards (9:16 and 1:1) (flag `sharing`) | Implemented | Automated tests passed | `src/share/card.ts`, `src/components/ShareCard.tsx`, `src/app/share/[encounterId].tsx` | Image capture (react-native-view-shot) and the share sheet need a development build; only the card model and privacy allowlist are tested. |
| XP, levels, contracts, local achievements | Implemented | Automated tests passed | `src/domain/`, `src/db/` | None for launch. |
| Curated catalog and Wikipedia-derived specs (CC BY-SA 4.0) | Implemented | Automated tests passed | `src/catalog/`, `data/specs.json` | Human review of spec records against manufacturer material. |
| Fictional, seeded street intel (never real security data) | Implemented | Automated tests passed | `src/domain/intel.ts`, `docs/INTEL.md` | None. |
| Wallet and transaction history (flag `economy`) | Implemented | Automated tests passed | `src/app/economy/wallet.tsx`, `server/src/economy/store.ts` | Device check. |
| Garage albums and manufacturer collection progress (flag `economy`) | Implemented | Automated tests passed | `src/app/economy/albums.tsx`, `src/economy/albums.ts` | Device check. |
| Crates with published odds, pity, accessible reveal, interrupted-opening recovery (flag `crates`) | Implemented | Automated tests passed | `src/app/economy/crates.tsx`, `src/app/economy/open.tsx`, `server/src/economy/` | Off by default in the private alpha (FEATURES=economy). Legal review of earned-only crates (loot-box rules) before public launch. |
| Deterministic showroom (flag `crates`) | Implemented | Automated tests passed | `src/app/economy/showroom.tsx` | Off in the private alpha (crates flag). Device check. |
| Marketplace browsing, listing, buying, cancelling (flag `marketplace`) | Implemented | Automated tests passed | `src/app/economy/market.tsx`, `src/app/economy/collectible/[id].tsx` | Off by default in the private alpha (FEATURES=economy). Device check; moderation tooling for reports. |
| Wishlist and watchlist (flag `marketplace`) | Implemented | Backend only | `src/app/economy/market.tsx`, `src/app/vehicle/[vehicleId].tsx` | Off by default in the private alpha (FEATURES=economy). Server is tested; no client UI test for toggling. |
| Vehicle provenance (owners by public handle only) (flag `economy`) | Implemented | Backend only | `src/app/economy/collectible/[id].tsx` | Server tested for privacy; client screen has no UI test. |
| Season track and server achievements (flag `seasons`) | Implemented | Automated tests passed | `src/app/economy/season.tsx` | Seasons off in the private alpha; achievements available. Device check. |
| Cosmetic customisation (flag `social`) | Implemented | Automated tests passed | `src/app/economy/customise.tsx` | Equipping needs the social group, so customisation is hidden in the private alpha. Draw equipped cosmetics in the garage and scanner. |
| Public collector profiles, report and block (flag `social`) | Implemented | Backend only | `src/app/economy/profile.tsx` | Off by default in the private alpha (FEATURES=economy). Client screen has no UI test; operator moderation queue not built. |
| VYNR Black entitlement-aware interface (flag `subscriptions`) | Implemented | Blocked | `src/app/economy/black.tsx`, `server/src/economy/billing.ts` | Off by default in the private alpha (FEATURES=economy). Needs App Store and Play products, App Store Server API key and Google service account, then verifiers. Purchase is never offered until then. |
| Account deletion and data export (local and server) (flag `economy`) | Implemented | Automated tests passed | `src/app/economy/profile.tsx`, `src/app/(tabs)/profile.tsx`, `server/src/economy/store.ts` | Privacy policy text and store forms. |
| Health, readiness, operator status (latency, escalation, spend), config checks | Implemented | Automated tests passed | `server/src/ops.ts`, `server/src/app.ts` | Wire an uptime check to /health/ready after deployment. |
| Checked SQLite backups and restore | Implemented | Automated tests passed | `server/src/backup.ts`, `server/scripts/backup.ts` | Schedule hourly on the host and copy off-box; test a restore on the real host. |
| Crash reporting architecture (scrubbed, local sink) | Implemented | Automated tests passed | `src/services/crashReporting.ts` | Owner to choose a provider (for example Sentry); implement CrashSink for it. |
| Recognition accuracy benchmark harness | Implemented | Automated tests passed | `server/scripts/benchmark.ts`, `docs/BENCHMARK.md` | Never run on real photos. Needs ~300 licensed photos and an API key. |
| Discovery receipts kept on the phone and reconciled after restarts (flag `economy`) | Implemented | Automated tests passed | `src/economy/claims.ts`, `src/db/migrations.ts`, `test/economy/claims.test.ts` | Device check of kill-and-reopen during a claim (docs/PROMPT5_REPORT.md). |
| Private alpha feature defaults (core economy only), enforced by the API | Implemented | Automated tests passed | `server/src/config.ts`, `src/economy/flags.ts`, `server/test/hardening.test.ts` | Owner decides when to enable each further group. |
| Private staging deployment kit (HTTPS, persistent SQLite, backups, restore, rollback) | Implemented | Automated tests passed | `deploy/staging/`, `server/Dockerfile` | Rehearsed locally in Docker only. Needs a host, a domain and an API key from the owner. |
| Collector account recovery without personal data (flag `economy`) | Not started | Not started | `docs/ACCOUNT_RECOVERY.md` | Investigated; recommended a recovery code first. Needs the owner to decide whether accounts may become transferable. |
| iOS and Android native builds (EAS) | In development | Blocked | `eas.json`, `app.json`, `docs/NATIVE_READINESS.md` | expo prebuild generates both native projects cleanly. Compiling needs EAS (owner account) or a machine with the Android SDK and Xcode; the Android SDK download is blocked in the cloud build environment. |

### Verification levels

The levels are separate:

- **Unit tested:** logic with mocks.
- **Integration tested:** real SQLite, the real HTTP server, rendered screens or the Docker staging rehearsal, with fakes only at external services.
- **Native built, device verified, live API verified, deployed and production ready:** each requires that the real check happened. None has.

`test/projectStatus.test.ts` fails if any of the last five is set without being recorded.

| Feature | Implemented | Unit tested | Integration tested | Native built | Device verified | Live API verified | Deployed | Production ready |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Automatic live scanner (no shutter) | Yes | Yes | Yes | No | No | No | No | No |
| On-device pre-filter for obvious non-vehicles (not vehicle detection) | Yes | Yes | No | No | No | No | No | No |
| Face and plate pixelation before upload (fail closed) | Yes | Yes | No | No | No | No | No | No |
| Cloud recognition (Claude Haiku 5.5 with Sonnet 5.5 escalation) | Yes | Yes | Yes | No | No | No | No | No |
| Spend ceilings ($2/day), rate limits, duplicate cache | Yes | Yes | Yes | No | No | No | No | No |
| Discovery reveal with rarity-specific motion, sound and haptics | Yes | Yes | Yes | No | No | No | No | No |
| Anonymous collector account with keychain/keystore token | Yes | Yes | Yes | No | No | No | No | No |
| Server-confirmed discovery claims (idempotent, photo-replay resistant) | Yes | Yes | Yes | No | No | No | No | No |
| Discovery share cards (9:16 and 1:1) | Yes | Yes | No | No | No | No | No | No |
| XP, levels, contracts, local achievements | Yes | Yes | Yes | No | No | No | No | No |
| Curated catalog and Wikipedia-derived specs (CC BY-SA 4.0) | Yes | Yes | Yes | No | No | No | No | No |
| Fictional, seeded street intel (never real security data) | Yes | Yes | Yes | No | No | No | No | No |
| Wallet and transaction history | Yes | Yes | Yes | No | No | No | No | No |
| Garage albums and manufacturer collection progress | Yes | Yes | Yes | No | No | No | No | No |
| Crates with published odds, pity, accessible reveal, interrupted-opening recovery | Yes | Yes | Yes | No | No | No | No | No |
| Deterministic showroom | Yes | Yes | Yes | No | No | No | No | No |
| Marketplace browsing, listing, buying, cancelling | Yes | Yes | Yes | No | No | No | No | No |
| Wishlist and watchlist | Yes | Yes | No | No | No | No | No | No |
| Vehicle provenance (owners by public handle only) | Yes | Yes | No | No | No | No | No | No |
| Season track and server achievements | Yes | Yes | Yes | No | No | No | No | No |
| Cosmetic customisation | Yes | Yes | Yes | No | No | No | No | No |
| Public collector profiles, report and block | Yes | Yes | No | No | No | No | No | No |
| VYNR Black entitlement-aware interface | Yes | No | No | No | No | No | No | No |
| Account deletion and data export (local and server) | Yes | Yes | Yes | No | No | No | No | No |
| Health, readiness, operator status (latency, escalation, spend), config checks | Yes | Yes | Yes | No | No | No | No | No |
| Checked SQLite backups and restore | Yes | Yes | Yes | No | No | No | No | No |
| Crash reporting architecture (scrubbed, local sink) | Yes | Yes | No | No | No | No | No | No |
| Recognition accuracy benchmark harness | Yes | Yes | No | No | No | No | No | No |
| Discovery receipts kept on the phone and reconciled after restarts | Yes | Yes | Yes | No | No | No | No | No |
| Private alpha feature defaults (core economy only), enforced by the API | Yes | Yes | Yes | No | No | No | No | No |
| Private staging deployment kit (HTTPS, persistent SQLite, backups, restore, rollback) | Yes | Yes | Yes | No | No | No | No | No |
| Collector account recovery without personal data | No | No | No | No | No | No | No | No |
| iOS and Android native builds (EAS) | No | No | No | No | No | No | No | No |

Features that depend on missing credentials or are not ready are controlled by two flags: the server's `FEATURES` variable and the app's `EXPO_PUBLIC_FEATURES`. A feature appears only when both allow it. Otherwise the screen says "Not available yet" and makes no requests. VYNR Black never offers a purchase until the server reports billing as configured.

## Technology stack

| Area | Choice |
| --- | --- |
| Mobile framework | Expo SDK 58 (`expo ~58.0.26`), React Native 0.88.1, React 19.3, React Compiler on |
| Language | TypeScript 6 (strict) for app and server; a little Python for asset generation |
| Navigation | Expo Router (file routes in `src/app/`, typed routes) |
| Local storage | expo-sqlite (game state, versioned migrations); expo-secure-store (collector token only); expo-file-system (redacted thumbnails) |
| Camera and on-device vision | expo-camera; Google ML Kit via `@infinitered/react-native-mlkit-*` (object detection, face detection, text recognition for plates) |
| Sharing | react-native-view-shot (card image), expo-sharing (system share sheet) |
| Server | Node 22.18+, plain `node:http`, TypeScript run by type stripping, no framework |
| Server database | SQLite through `node:sqlite` (WAL): one file for quotas and spend, one for the economy. Postgres port documented for multi-instance |
| Recognition | Anthropic Claude: Haiku 5.5 first pass, Sonnet 5.5 escalation for uncertain answers (`@anthropic-ai/sdk`) |
| Native dependencies needing a development build | ML Kit modules, expo-secure-store, react-native-view-shot, expo-dev-client |
| Testing | Jest 30 with jest-expo and Testing Library (app); `node:test` (server); real SQLite in both |
| Build | Metro/Hermes bundles (`expo export`), EAS Build profiles in `eas.json` |
| Deployment requirements | One small HTTPS host with a persistent volume, an Anthropic API key, an Expo account, Apple Developer and Google Play accounts |

## Architecture

The phone is offline-first for the game itself. The server holds the only secret (the AI key) and is authoritative for anything with value: VYNR Credits, collectibles, crates, the market and entitlements.

```mermaid
flowchart LR
  subgraph Phone
    CAM[Camera<br/>expo-camera] --> SCAN[Live scanner<br/>src/scanner]
    SCAN -->|boxes, sharpness,<br/>exposure, hash| GATES[Scan gates<br/>livePolicy.ts]
    GATES -->|chosen frame| PREP[Crop + redact faces and plates<br/>ML Kit, fail closed]
    PREP --> RG[Recognition gates<br/>consent, allowance<br/>recognition/gated.ts]
    RG -->|redacted JPEG,<br/>token| NET((HTTPS))
    RG --> MATCH[Catalog matching<br/>src/catalog]
    MATCH --> ID[Identify and register<br/>src/app/identify.tsx]
    ID --> LOCAL[(SQLite: encounters,<br/>XP ledger, contracts)]
    ID -->|recognitionId +<br/>vehicleId| CLAIMS[Claim queue<br/>src/economy/claims.ts]
    CLAIMS --> NET
    ECO[Economy screens<br/>src/app/economy] --> NET
    KEY[(Keychain/Keystore:<br/>collector token)] --- CLAIMS
    ID --> SHARE[Share card<br/>src/share]
  end
  subgraph Server["server/ (Node, one process)"]
    NET --> API[HTTP router<br/>app.ts]
    API --> LIM[Rate limits, spend<br/>ceilings, cache<br/>store.ts]
    API --> AI[Tiered provider<br/>Haiku then Sonnet]
    AI --> ANTH[Anthropic API]
    API --> ECOR[Economy routes<br/>economy/routes.ts]
    ECOR --> ECOS[(Economy SQLite:<br/>accounts, ledger,<br/>collectibles, market,<br/>entitlements)]
    API --> OPS[Health, readiness,<br/>operator status]
  end
```

- **Camera and scanner.** `src/scanner/useLiveScanner.ts` samples a silent still about every 0.7 s while the scanner is focused and the app is in the foreground (it stops on background). ML Kit proposes object boxes; `rejectNonVehicles` drops confidently non-vehicle objects and impossible shapes; `livePolicy.ts` waits for a large, steady, sharp, well-exposed, new view and applies a cooldown and a per-session cap.
- **Local image processing and privacy redaction.** The chosen frame is cropped to the target, faces and plates are pixelated on the phone (`src/services/redaction.ts`, `pixelate.ts`), metadata is stripped, and if redaction is unavailable or fails nothing is uploaded or saved.
- **Recognition pipeline.** `recognizeWithGates` re-checks consent and the daily allowance immediately before upload. The server validates, strips metadata again, applies per-install, per-IP and global limits, reserves worst-case cost against the $2/day ceiling, calls Haiku, escalates to Sonnet only when unsure, validates the JSON answer, and caches by image hash. With a collector token it stores the answer's candidates and returns a `recognitionId`.
- **Vehicle catalog.** A curated catalog (36 makes, 133 generations) with rarity tiers; specs from Wikipedia under CC BY-SA 4.0 with credit. Rarity always comes from the catalog, never from the AI.
- **Discovery registration.** The identify screen records the encounter locally (XP, contracts) and queues a claim with the `recognitionId`. The server accepts it only if the chosen vehicle is supported by that recognition, within 30 minutes, once; it then pays VC, mints a numbered collectible on a first discovery and adds season XP.
- **Account management.** An anonymous account is created on first launch when the economy is enabled; its token lives only in the keychain/keystore. Deletion and export exist both locally and on the server.
- **Progression.** Local: XP ledger, levels, contracts, achievements (pure engine in `src/domain`). Server: verified discoveries, achievements with VC rewards, season XP.
- **Economy, marketplace and entitlements.** Server-authoritative (`server/src/economy/`): ledger-only VC, crates with published odds and pity, idempotent writes, showroom, market with fee burn and trade hold, wishlist, watchlist, provenance, cosmetics, profiles, entitlements. The app (`src/economy/`, `src/app/economy/`) only displays and requests; it never computes balances, odds or ownership.
- **Persistent storage.** Phone: SQLite and secure storage. Server: two SQLite files on a persistent volume, with checked backups (`server/scripts/backup.ts`).

More detail: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), [docs/BACKEND.md](docs/BACKEND.md), [docs/ECONOMY.md](docs/ECONOMY.md), [docs/THREAT_MODEL.md](docs/THREAT_MODEL.md), [docs/PRIVACY.md](docs/PRIVACY.md).

## Repository structure

```
.
├── README.md, PROJECT_STATUS.json     Authoritative overview and machine-readable status
├── CLAUDE.md, AGENTS.md               Rules for AI agents (product rules, authority, review policy, Expo rules)
├── PROGRESS.md, TASKS.md              Running log and task list
├── deploy/staging/                    Private staging kit: Caddy HTTPS, compose, deploy/rollback, restore
├── app.json, eas.json                 Expo config (bundle id com.aaravjit.vynr) and EAS build profiles
├── src/
│   ├── app/                           Screens (Expo Router)
│   │   ├── (tabs)/index.tsx           Scanner: the home screen, automatic live scanning
│   │   ├── identify.tsx               Scan report, match choice, register discovery, queue server claim
│   │   ├── discovery/[encounterId]    Reveal with rarity feedback and server verification state
│   │   ├── share/[encounterId].tsx    Share card builder (Story 9:16, square 1:1)
│   │   └── economy/                   Wallet, albums, collectible, crates, open, showroom, market,
│   │                                  season, customise, profile, black
│   ├── scanner/                       Live scan loop, policy gates, tracking, ML Kit proposer and filter
│   ├── recognition/                   Provider interface, remote provider, shared gates, validation, matching
│   ├── economy/                       API client, account and token, claim queue, flags, hooks
│   ├── share/                         Share card model (privacy allowlist)
│   ├── domain/                        Pure engine: XP, contracts, achievements, intel, reveal feedback
│   ├── catalog/                       Catalog, specs (generated), data sources
│   ├── db/                            SQLite schema, migrations, repository
│   ├── services/                      Redaction, image prep, sound, export, crash reporting
│   └── state/                         App store and scan session
├── server/
│   ├── src/app.ts                     HTTP router, recognition endpoint, health and operator routes
│   ├── src/ops.ts                     Metrics, operator auth, startup config checks
│   ├── src/backup.ts                  Checked SQLite backups
│   ├── src/economy/                   Store (all economy SQL), routes, config, billing, catalog copy
│   ├── src/providers/                 Anthropic provider and Haiku → Sonnet tiering
│   ├── scripts/                       benchmark.ts, simulate-economy.ts, backup.ts, sync-shared.mjs
│   └── test/                          node:test suites
├── test/                              Jest: unit, real-SQLite integration, UI (including economy screens)
├── scripts/                           build-specs, project-status (refreshes PROJECT_STATUS.json), asset generators
├── data/                              specs.json (CC BY-SA 4.0) and its licence
└── docs/                              Architecture, backend, economy, privacy, threat model, deployment,
                                       benchmark (and manifest template), design, data sources, scanner audit,
                                       native readiness, account recovery, Prompt 3, 4 and 5 reports
```

## Testing and verification

Measured on 7 December 2026 in the cloud build environment (Linux, Node 22.23, Docker 29.9, no device, no simulator, no API key).

| Check | Result |
| --- | --- |
| App tests | **336 app tests**, all passed (Jest) |
| Server tests | **118 server tests**, all passed (`node:test`) |
| Type check | Passed (app and server, strict) |
| Lint | Passed, 0 errors, 0 warnings |
| iOS bundle | Passed (Hermes bundle via `expo export`). **Not a native build** |
| Android bundle | Passed (Hermes bundle via `expo export`). **Not a native build** |
| Native project generation | Passed (`expo prebuild` for iOS and Android; permissions and autolinking checked; docs/NATIVE_READINESS.md) |
| iOS native build | Not available (needs macOS and Xcode, or EAS) |
| Android native build | Not available (the Android SDK download is blocked here; needs EAS or a local SDK) |
| Staging rehearsal | Passed locally in Docker: HTTPS, readiness, operator-only status, disabled features, persistence, backups, restore, automatic rollback (deploy/staging/README.md) |
| Dependency audit | Server 0 findings. App: 22 moderate (glob, minimatch) in Expo CLI and Jest tooling only; fixes need breaking upgrades |
| Economy simulation | Passed: 90 days, 240 players, all invariants hold |
| CI | GitHub Actions `CI` runs verify, spec freshness and bundle export on every PR; see the PR checks |
| Device testing | **Not done** |
| Live API testing | **Not done** |
| Recognition benchmark | **Not run** (harness tested with a fake provider; no accuracy numbers exist) |

**Automated tests versus real-world verification.** Every automated test runs against mocks, a fake recognition provider, a fake economy server, or in-memory SQLite. They prove logic, privacy gates, idempotency, invariants and UI states. They do **not** prove camera behaviour, ML Kit accuracy, redaction recall on real photos, haptics, share-sheet behaviour, secure-storage behaviour on devices, real recognition accuracy, latency or cost.

Known limitations of the tests:

- The scanner's native pieces (camera capture, ML Kit detectors and classifier labels) are mocked.
- Market wishlist and watchlist toggles and the provenance screen have no UI tests yet; their server endpoints are tested.
- The claim-queue race tests control timing with explicit promises; they prove the queue's logic, not SQLite or keychain timing on a phone.
- Share card image capture is not tested (needs a native build); the card model and its privacy allowlist are.
- The economy simulation is not bit-for-bit reproducible because ids are random; invariants are checked every run.

Reproduce:

```bash
npm ci && npm --prefix server ci
npm run verify                                   # app typecheck, lint, Jest; server typecheck, node:test
EXPO_OFFLINE=1 npm run export:check              # iOS and Android Hermes bundles
(cd server && node scripts/simulate-economy.ts 90 240 1)
npm run status:update                            # re-measures test counts into PROJECT_STATUS.json
```

## Deployment

Full procedure: [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md). Summary:

**Local development**

```bash
npm ci && npm --prefix server ci
cp .env.example .env.local                       # app: public values only
cp server/.env.example server/.env               # server: add ANTHROPIC_API_KEY (never commit .env)
(cd server && node --env-file=.env src/index.ts)
npx expo start                                   # development builds default to labelled simulated recognition
```

**Environment variables** (names only; values are never committed):

| Where | Variable | Purpose |
| --- | --- | --- |
| App (public) | `EXPO_PUBLIC_RECOGNITION_ENDPOINT` | Server URL; https required in release builds |
| App (public) | `EXPO_PUBLIC_RECOGNITION_MODE` | `remote` or `mock` (mock is refused in release builds) |
| App (public) | `EXPO_PUBLIC_ECONOMY_ENDPOINT` | Optional; defaults to the recognition endpoint |
| App (public) | `EXPO_PUBLIC_FEATURES` | Optional allowlist of features this build may show |
| Server (secret) | `ANTHROPIC_API_KEY` | Required |
| Server (secret) | `OPS_TOKEN` | Optional operator token (32+ characters) for `/v1/ops/status` |
| Server | `DAILY_SPEND_LIMIT_USD`, `MONTHLY_SPEND_LIMIT_USD` | Default 2 and 50. Above $2/day needs `SPEND_LIMIT_OWNER_APPROVED=yes` (owner approval) |
| Server | `STATE_FILE`, `ECONOMY_STATE_FILE` | SQLite files on a persistent volume |
| Server | `FEATURES` | Private alpha default `economy`. Other groups only with the owner's approval |
| Server | `TRUST_PROXY`, `NODE_ENV` | Production requires `TRUST_PROXY` to be set explicitly |

All server settings: [`server/.env.example`](server/.env.example).

**Backend deployment.** Use `deploy/staging/` on one small VM: Caddy for HTTPS, the server container with a persistent volume, hourly checked backups, `deploy.sh` (backup first, automatic rollback) and `restore.sh`. It was rehearsed locally, not on a real host. In short: one container (`server/Dockerfile`) with a persistent volume at `/app/data`, HTTPS in front, one instance. Check `GET /health` (liveness) and `GET /health/ready` (databases and economy invariants). Schedule `node scripts/backup.ts /app/backups` hourly and copy backups off the host. Lowest-cost options and the step-by-step are in `docs/DEPLOYMENT.md`. Nothing has been deployed.

**Database requirements.** SQLite 3 through Node's built-in `node:sqlite`; a persistent disk of a few hundred MB is enough for a beta. One writer only: move to Postgres before running more than one instance (docs/BACKEND.md).

**iOS development build.** Expo account and an Apple Developer membership. `npx eas-cli@latest build --profile development --platform ios` (or `development-simulator` for the Simulator), install, then `npx expo start --dev-client`.

**Android development build.** `npx eas-cli@latest build --profile development --platform android`, install the APK, then `npx expo start --dev-client`.

**TestFlight preparation.** App Store Connect app for `com.aaravjit.vynr`, privacy labels (photos sent with consent, not linked to identity, not stored; no tracking or location), a privacy policy URL, `eas build --profile production --platform ios`, `eas submit --platform ios`.

**Google Play internal testing.** Play Console app, data-safety form, content rating (mention earned-only random crates), `eas build --profile production --platform android`, upload the AAB to the internal testing track.

## Launch blockers

Actual blockers, by priority:

| Blocker | Severity | Owner action required | Technical action required | Status |
| --- | --- | --- | --- | --- |
| No Anthropic API key on a server (internal-build) | critical | Create a key, set a workspace spend limit, choose a host and domain | Run deploy/staging/deploy.sh (rehearsed locally) | waiting on owner |
| Never run on a physical device (internal-build) | critical | Expo account; Apple Developer membership for iPhone installs | eas build --profile development, then the device test script | waiting on owner |
| Redaction recall unmeasured on real photos (closed-beta) | critical | Provide or approve test photos | Run the device script and record misses | open |
| Recognition accuracy unmeasured (closed-beta) | high | Provide ~300 licensed photos and approve the benchmark spend (within the $2/day ceiling across days) | Fill docs/benchmark-manifest.template.json, run --check, then benchmark.ts --max-cost-usd 2 | waiting on owner |
| No account recovery (closed-beta) | medium | Decide whether accounts may become transferable (docs/ACCOUNT_RECOVERY.md) | Recovery code, then optional passkeys | waiting on owner |
| No published privacy policy or store privacy forms (closed-beta) | high | Publish a policy based on docs/PRIVACY.md | Link it in the app and store listings | waiting on owner |
| Legal review of earned-only crates and subscription disclosures (public-mvp) | high | Get a legal review | Keep crates behind the crates flag until cleared | waiting on owner |
| No App Store Connect or Play Console app (closed-beta) | high | Create both apps; confirm bundle id com.aaravjit.vynr | eas submit to TestFlight and Play internal testing | waiting on owner |
| VYNR Black has no store products or verifiers (post-launch) | medium | Products, App Store Server API key, Google service account | Implement the verifiers; keep the subscriptions flag off until then | waiting on owner |
| Repository has no licence (public-mvp) | low | Choose a licence | Add LICENSE | waiting on owner |

Optional enhancements (not blockers): on-device vehicle classifier (the current filter is not vehicle detection), perceptual near-duplicate detection, Postgres port, operator moderation queue and dashboards, rendering cosmetics in the garage and scanner, localisation, more catalog generations, AutoDB data (on hold pending the owner's evaluation).

## Roadmap

1. **Internal development build (private alpha).** Minimum: staging deployed with an API key (`deploy/staging/`); development build on one iPhone and one Android phone; live scanning, redaction, recognition, registration, verified claim and share card working end to end; device test script passed.
2. **Closed beta.** Minimum: scanner thresholds tuned from device data; benchmark run and recorded; redaction recall measured; privacy policy published; TestFlight and Play internal testing; backups scheduled; crash-reporting provider chosen; economy flags on for testers.
3. **Public MVP.** Minimum: legal review of crates and disclosures; store listings and ratings; accessibility pass with VoiceOver and TalkBack; spend monitoring and alerts; licence chosen.
4. **Post-launch economy expansion.** VYNR Black with real store verifiers, seasonal and manufacturer crates through remote config, shareable public profile links, moderation tooling.
5. **Long-term scaling.** Postgres for the economy, shared rate-limit store, multiple server instances, device attestation, catalog expansion and localisation.

## AI Agent Handoff — Read This First

**What VYNR is.** A camera-first car-spotting collection game (Expo SDK 58, React Native, TypeScript) with a small Node server that holds the AI key and runs a server-authoritative economy.

**Where development stopped (7 December 2026).** Prompt 5 (private-alpha hardening) is on `claude/project-thread-u50xio`, draft PR #4 to `main`, on top of Prompt 4. Prompt 5 added:

- idempotent discovery claims that replay the original receipt;
- photo-replay resistance (`claimed_images`);
- a durable claim queue in SQLite with receipts reconciled after restarts, and fixes for its races;
- "Confirmed discovery" wording, which says it is not proof of an in-person sighting;
- private-alpha feature defaults enforced by the API;
- worst-case settlement of aborted model calls;
- native config fixes and a prebuild check;
- the remaining UI tests;
- a scanner and redaction audit;
- a staging kit rehearsed in Docker;
- benchmark preparation with a $2 cost cap.

See `docs/PROMPT5_REPORT.md`. Prompt 4 It adds: account bootstrap with a keychain token; `recognitionId` from the cloud answer to a persisted, retried discovery claim; the full client economy on the existing server API, behind feature flags; share cards; rarity-specific reveals; on-device non-vehicle rejection; server health, readiness, operator status, config checks and backups; an expanded benchmark; crash-reporting architecture; this README and `PROJECT_STATUS.json`.

**Latest implementation.** Branch `claude/project-thread-u50xio`. PR #1, #2 and #3 are frozen and superseded; do not build on them.

**Read first.** `CLAUDE.md` (non-negotiable product rules and authority), `PROJECT_STATUS.json`, `docs/PROMPT5_REPORT.md`, `docs/PROMPT4_REPORT.md`, `docs/PROMPT3_REPORT.md`, `docs/BACKEND.md`, `docs/PRIVACY.md`, `AGENTS.md` (Expo rules).

**What works (automated tests and a local Docker rehearsal only).**

- live scan gating and camera shutdown on backgrounding;
- redaction gates, which fail closed;
- the recognition pipeline against a fake provider;
- local progression;
- all economy server operations and invariants;
- idempotent, replay-resistant discovery claims and the durable claim queue;
- every economy client screen against a fake server;
- share card privacy;
- ops endpoints;
- backups, restore and rollback in the staging kit.

**What is unverified.** Everything on a physical device; the live Anthropic API; recognition accuracy; redaction recall; secure storage, haptics, share sheet and image capture on devices; deployment; store builds and purchases.

**Established decisions (do not relitigate).**

- Expo Router + SQLite on the phone; Node + `node:sqlite` on the server, one instance.
- Haiku first, with Sonnet escalation.
- Anonymous accounts with bearer tokens.
- Discoveries must cite a server `recognitionId`, claims are idempotent, and one photo backs one discovery.
- A "confirmed" discovery means the car was recognised in a photo, not that it was seen in person.
- The private alpha runs with `FEATURES=economy`.

Also established: VC is earned only and never sold; subscribers get no odds, VC or market advantage; specs from Wikipedia under CC BY-SA 4.0 with attribution; confidence shown only as a band, never a percentage; original Dusk design (dark violet, pink/violet/blue, Inter Tight, glass).

**Restrictions that must not change.** No real vehicle security data, ever. Faces and plates are blurred on the phone before anything leaves it, failing closed. No frame streaming; never loosen scan gates without owner approval. No secrets in `EXPO_PUBLIC_*`, the bundle, logs or fixtures. The $2/day spend ceiling stays unless the owner approves in writing. Never fabricate test results, screenshots, device checks or benchmark numbers. No Rockstar or other third-party assets.

**Next development task.**

1. Owner: deploy `deploy/staging/` with a key and domain, and build development clients with EAS.
2. Run the device scripts (PROGRESS.md and `docs/PROMPT5_REPORT.md`) and record redaction misses.
3. Tune `DEFAULT_LIVE_SCAN_CONFIG`.
4. Run the benchmark within the $2/day cap.

In code:

- a recovery code, if the owner approves (`docs/ACCOUNT_RECOVERY.md`);
- perceptual near-duplicate detection, if the benchmark shows replays;
- UI tests for wishlist, watchlist and provenance.

**Needs explicit owner approval.** Merging any PR; buying anything or deploying paid infrastructure; creating or using credentials; raising the spend ceiling; enabling billing or publishing to stores; changing protected paths (`.github/`, `CLAUDE.md`, `AGENTS.md`, spend and quota config).

**Keep this file current.** Update `README.md` and `PROJECT_STATUS.json` at the end of every substantial phase (`npm run status:update` re-measures test counts).

## Safety

VYNR is for spotting cars from public places. Never use it while driving, never enter private property, and never touch or approach a vehicle to photograph it.

## Licence

No licence has been chosen yet; all rights reserved by the owner until one is added. Spec data in `data/specs.json` is CC BY-SA 4.0 (see `data/LICENSE-specs.md`).
