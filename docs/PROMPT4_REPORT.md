# Prompt 4 report: launch acceleration

Branch `claude/project-thread-u50xio`, started from `integration/prompt3` at
7581966 on 6 December 2026. Counts and the source revision are in
`PROJECT_STATUS.json`, measured by `npm run status:update`.

Nothing in this phase ran on a phone, a simulator, a deployed server or the
live Anthropic API. The build environment has no iOS or Android runtime and no
API key. Everything below was verified by automated tests, type checks, lint
and Hermes bundle exports only.

## What changed

**Verified discovery loop.** The app creates an anonymous collector account
on first start (when the economy is switched on), keeps the token in the
Keychain or Keystore (`expo-secure-store`, this device only) and sends it with
recognition requests. The server answers with a `recognitionId`. After the
player registers the car, the app claims the discovery with that id; claims
that fail on the network are queued for 30 minutes and retried when the app
returns to the foreground. The reveal screen shows "Verified discovery #n",
the VC earned and the collectible serial only after the server confirms.
Manual and simulated identifications never claim.

**Scanner.** Objects that ML Kit confidently labels as food, plants, home goods
or fashion, and shapes no car has (such as a standing person), are rejected on
the phone before any upload (`src/scanner/objectDetector.ts`). *Correction
(Prompt 5): an earlier version of this report said people, animals and bikes
are rejected. Animals, bicycles, motorcycles and groups of people pass this
filter; see docs/SCANNER_AUDIT.md.* The existing gates, consent, allowance and
redaction checks are unchanged.

**Reveal.** Rarity-specific haptic beats and glow (`src/domain/feedback.ts`),
on top of the existing sounds. Confidence is shown as a band everywhere; the
vehicle screen used to show a percentage, which broke a CLAUDE.md rule.

**Share cards.** Portrait (1080×1920) and square (1080×1080) cards from an
allowlist (`src/share/card.ts`): make, model, generation, years, rarity,
discovery number, XP, VC, collector name and month spotted. No location,
plates, exact time or intel. The photo is optional and only a redacted one.

**Client economy** (`src/economy/`, `src/app/economy/`): hub, wallet with
paged history, garage albums by manufacturer, collectible detail with
provenance, listing and two-step scrapping, crates with full odds, per-car
odds and the pity counter, crate opening with a fixed idempotency key,
retry, recovery of openings interrupted before they were seen and a
reduce-motion reveal, showroom, market with buy at the shown price, wishlist
and watchlist, season tiers and achievements, cosmetics, profile (handle,
public toggle, lookup, block, report, export, delete) and a VYNR Black screen
that reads entitlements and sells nothing. Every screen reuses the server API.
Each group sits behind the server's `FEATURES` and the client's
`EXPO_PUBLIC_FEATURES`; a disabled group shows "Not available yet" and makes
no request.

**Operations.** `/health/ready`, operator-only `/v1/ops/status`, startup
checks that protect the $2 daily ceiling (`SPEND_LIMIT_OWNER_APPROVED=yes` is
required to raise it), checked SQLite backups (`server/scripts/backup.ts`),
crash reporting with scrubbing and no vendor, EAS profiles, Docker health
check, and `docs/DEPLOYMENT.md` updates for low-cost hosting.

**Benchmark.** The manifest takes `expect` (`vehicle`, `no_vehicle`,
`unknown_vehicle`) and the run computes false positives, unknown-car
handling, night and modified accuracy, confident errors, escalation rate,
latency and cost per successful discovery. No results exist yet.

**Status files.** `README.md` rewritten, `PROJECT_STATUS.json` with its schema
(`docs/project-status.schema.json`) and generator (`npm run status:update`),
and a test that fails when the README's counts drift or the status file
claims device, production or deployment verification.

## Device test script (Prompt 4 additions)

Run after the test script in PROGRESS.md, on a development build
(`eas build --profile development`) against a deployed server with
`FEATURES` and `EXPO_PUBLIC_FEATURES` including `economy`.

1. Fresh install: confirm an account is created (Economy, Profile shows a
   handle) and that reinstalling creates a new one.
2. Scan a car with the server reachable. After Register, the reveal shows
   "Verified discovery #n" and +VC within a few seconds. Wallet lists the
   reward once.
3. Repeat with airplane mode on at the moment of Register, then turn it off
   and bring the app to the foreground within 30 minutes: the claim is sent
   once and the wallet shows one reward.
4. Point the camera at a person, a dog and a bicycle: no upload happens
   (check the server's ops status request count does not move).
5. Open a crate, then kill the app during the reveal. Reopen Crates: the
   unseen opening is shown once, and the wallet was charged once.
6. Turn on Reduce Motion and open a crate: the reveal is static and can be
   skipped; VoiceOver and TalkBack read the odds table and the result.
7. List a collectible, buy it from a second device, check provenance on both.
8. Share a discovery in portrait and square. Inspect the image: no plate,
   face, place or time beyond the month.
9. Export and delete the collector account; the phone forgets the token and
   a new account starts on next launch.
10. Background the app while scanning: the camera stops and no frames are
    sent until it returns.

## Not done

- Device, simulator, live API, deployment and store checks (owner
  credentials and hardware needed).
- UI tests for the showroom, season, customise and profile screens; equipped
  cosmetics are stored but not yet drawn in the garage and scanner.
- Account recovery across reinstalls (needs Sign in with Apple or Google).
- Store billing verifiers (subscriptions stay off).

See the README's launch blockers and `PROJECT_STATUS.json` for the owner
actions.
