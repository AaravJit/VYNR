/**
 * Prompt 5 regression tests: idempotent discovery claims, photo replay
 * resistance, account isolation, private-alpha feature defaults and spend
 * ceilings under concurrency, timeouts, restarts and upstream failures.
 */
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, it } from 'node:test';

import { DEFAULT_FEATURES, loadConfig } from '../src/config.ts';
import { DEFAULT_ECONOMY } from '../src/economy/config.ts';
import { FEATURES } from '../src/economy/routes.ts';
import { EconomyError } from '../src/economy/store.ts';
import { UpstreamError } from '../src/providers/types.ts';
import { QuotaStore } from '../src/store.ts';
import { candidatesFor, catalog, discover, key, store, T0 } from './economyHelpers.ts';
import { type Harness, imageBody, startServer, uniqueImageBody } from './helpers.ts';

const COMMON = 'toyota-corolla-e210';
const HASH_A = 'a'.repeat(64);
const HASH_B = 'b'.repeat(64);

function code(fn: () => unknown): string {
  try {
    fn();
  } catch (e) {
    if (e instanceof EconomyError) return e.code;
    throw e;
  }
  return 'ok';
}

let h: Harness | null = null;
afterEach(async () => {
  await h?.close();
  h = null;
});

describe('idempotent discovery claims', () => {
  it('returns the original receipt when a successful claim is retried, without paying again', () => {
    const s = store();
    const a = s.createAccount(T0).accountId;
    const rec = s.recordRecognition(a, candidatesFor(COMMON), T0, HASH_A);
    const first = s.claimDiscovery(a, rec, COMMON, T0 + 1000);
    assert.equal(first.replayed, false);
    // The response was lost; the app retries, even after the claim window.
    const again = s.claimDiscovery(a, rec, COMMON, T0 + 2 * 60 * 60_000);
    assert.equal(again.replayed, true);
    assert.deepEqual({ ...again, replayed: false }, first, 'same receipt, same discovery id, same collectible');
    assert.equal(s.balanceOf(a), first.balance, 'no second reward');
    assert.equal(s.discoveries(a).length, 1);
    assert.equal(s.inventory(a).length, 1, 'no second collectible');
    assert.deepEqual(s.checkInvariants(), []);
  });

  it('refuses to reuse a recognition for a different vehicle', () => {
    const s = store();
    const a = s.createAccount(T0).accountId;
    const camry = 'toyota-camry-xv70';
    const rec = s.recordRecognition(a, [...candidatesFor(COMMON), ...candidatesFor(camry, 0.8)], T0);
    s.claimDiscovery(a, rec, COMMON, T0);
    assert.equal(code(() => s.claimDiscovery(a, rec, camry, T0)), 'already_claimed');
  });

  it('never shows one account the receipt of another', () => {
    const s = store();
    const a = s.createAccount(T0).accountId;
    const b = s.createAccount(T0).accountId;
    const rec = s.recordRecognition(a, candidatesFor(COMMON), T0, HASH_A);
    s.claimDiscovery(a, rec, COMMON, T0);
    assert.equal(code(() => s.claimDiscovery(b, rec, COMMON, T0)), 'recognition_not_found');
    assert.equal(s.discoveries(b).length, 0);
  });

  it('pays once when two server processes race to claim the same recognition', () => {
    const dir = mkdtempSync(join(tmpdir(), 'vynr-claim-'));
    try {
      const path = join(dir, 'economy.sqlite');
      const one = store({ path });
      const two = store({ path });
      const a = one.createAccount(T0).accountId;
      const rec = one.recordRecognition(a, candidatesFor(COMMON), T0, HASH_A);
      const r1 = one.claimDiscovery(a, rec, COMMON, T0);
      const r2 = two.claimDiscovery(a, rec, COMMON, T0);
      assert.deepEqual([r1.replayed, r2.replayed], [false, true]);
      assert.equal(two.balanceOf(a), DEFAULT_ECONOMY.discoveryVc.common);
      assert.deepEqual(two.checkInvariants(), []);
      one.close();
      two.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('reward path audit', () => {
  it('pays every reward once: achievements, season tiers, scrapping', () => {
    const s = store();
    const a = s.createAccount(T0).accountId;
    for (const v of catalog.vehicles.filter((x) => catalog.countryOf(x) === 'JP').slice(0, 4)) discover(s, a, v.id, T0);
    s.claimAchievement(a, 'first-spot', T0);
    s.claimSeasonTier(a, 'midnight-japan', 1, 'free', T0);
    const after = s.balanceOf(a);
    assert.equal(code(() => s.claimAchievement(a, 'first-spot', T0)), 'already_claimed');
    assert.notEqual(code(() => s.claimSeasonTier(a, 'midnight-japan', 1, 'free', T0)), 'ok');
    assert.equal(s.balanceOf(a), after);

    const item = s.inventory(a)[0]!;
    const k = key();
    const first = s.scrap(a, item.id, k, T0);
    assert.deepEqual(s.scrap(a, item.id, k, T0), first, 'a retried scrap returns the same result');
    assert.notEqual(code(() => s.scrap(a, item.id, key(), T0)), 'ok', 'a burned collectible cannot be scrapped again');
    assert.equal(s.balanceOf(a), after + (first as { refund: number }).refund);
    assert.deepEqual(s.checkInvariants(), []);
  });
});

describe('photo replay resistance', () => {
  it('lets one photo back only one discovery for the same account', () => {
    const s = store();
    const a = s.createAccount(T0).accountId;
    s.claimDiscovery(a, s.recordRecognition(a, candidatesFor(COMMON), T0, HASH_A), COMMON, T0);
    const balance = s.balanceOf(a);
    const replay = s.recordRecognition(a, candidatesFor(COMMON), T0 + 60_000, HASH_A);
    assert.equal(code(() => s.claimDiscovery(a, replay, COMMON, T0 + 60_000)), 'duplicate_image');
    assert.equal(s.balanceOf(a), balance);
    assert.equal(s.discoveries(a).length, 1);
    // A different photo of the same car is a normal repeat sighting.
    assert.equal(s.claimDiscovery(a, s.recordRecognition(a, candidatesFor(COMMON), T0 + 120_000, HASH_B), COMMON, T0 + 120_000).first, false);
  });

  it('blocks the same photo on another account, and after the first account is deleted', () => {
    const s = store();
    const a = s.createAccount(T0).accountId;
    const b = s.createAccount(T0).accountId;
    s.claimDiscovery(a, s.recordRecognition(a, candidatesFor(COMMON), T0, HASH_A), COMMON, T0);
    assert.equal(code(() => s.claimDiscovery(b, s.recordRecognition(b, candidatesFor(COMMON), T0, HASH_A), COMMON, T0)), 'duplicate_image');
    s.deleteAccount(a, T0 + 1000);
    const c = s.createAccount(T0 + 2000).accountId;
    assert.equal(code(() => s.claimDiscovery(c, s.recordRecognition(c, candidatesFor(COMMON), T0 + 2000, HASH_A), COMMON, T0 + 2000)), 'duplicate_image');
    assert.equal(s.balanceOf(b), 0);
    assert.equal(s.balanceOf(c), 0);
  });

  it('keeps a failed duplicate claim from consuming the recognition or the photo', () => {
    const s = store();
    const a = s.createAccount(T0).accountId;
    const rec = s.recordRecognition(a, candidatesFor(COMMON), T0, HASH_A);
    const other = catalog.vehicles.find((v) => v.manufacturerId !== 'toyota')!;
    assert.equal(code(() => s.claimDiscovery(a, rec, other.id, T0)), 'not_supported_by_recognition');
    assert.equal(s.claimDiscovery(a, rec, COMMON, T0).replayed, false, 'a rejected claim changes nothing');
  });

  it('stops a cached photo from earning twice over HTTP, and replays the receipt', async () => {
    const economy = store();
    h = await startServer({}, { economy });
    const call = async (path: string, token: string, body: unknown) => {
      const res = await fetch(`${h!.url}${path}`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      return { status: res.status, body: (await res.json()) as Record<string, unknown> };
    };
    const { token } = economy.createAccount(h.clock.now());
    const photo = imageBody();
    const vehicle = catalog.vehicles.find((v) => v.manufacturerId === 'porsche' && v.model === '911')!;
    const first = (await (await h.post(photo, { Authorization: `Bearer ${token}` })).json()) as { recognitionId: string };
    const second = await h.post(photo, { Authorization: `Bearer ${token}` });
    assert.equal(second.headers.get('x-recognition-cache'), 'hit');
    const secondId = ((await second.json()) as { recognitionId: string }).recognitionId;
    assert.notEqual(secondId, first.recognitionId);

    const claim = await call('/v1/discoveries', token, { recognitionId: first.recognitionId, vehicleId: vehicle.id });
    assert.equal(claim.status, 200);
    const retry = await call('/v1/discoveries', token, { recognitionId: first.recognitionId, vehicleId: vehicle.id });
    assert.deepEqual([retry.status, retry.body.discoveryId, retry.body.replayed], [200, claim.body.discoveryId, true]);
    const replay = await call('/v1/discoveries', token, { recognitionId: secondId, vehicleId: vehicle.id });
    assert.deepEqual([replay.status, replay.body.error], [409, 'duplicate_image']);
    assert.equal(h.provider.calls.length, 1, 'one paid model call');
  });
});

describe('private alpha defaults', () => {
  it('enables only the core economy unless the owner lists more', () => {
    assert.equal(DEFAULT_FEATURES, 'economy');
    assert.deepEqual([...loadConfig({}).features], ['economy']);
    assert.deepEqual([...loadConfig({ FEATURES: '  ' }).features], ['economy']);
    assert.deepEqual([...loadConfig({ FEATURES: 'economy,crates' }).features], ['economy', 'crates']);
    assert.throws(() => loadConfig({ FEATURES: 'economy,lootboxes' }));
  });

  it('refuses every disabled route by direct request, with or without a token', async () => {
    const economy = store();
    h = await startServer({}, { economy });
    const { token } = economy.createAccount(h.clock.now());
    const disabled: [string, string][] = [
      ['GET', '/v1/crates/street/odds'],
      ['GET', '/v1/crates/street/pity'],
      ['POST', '/v1/crates/street/open'],
      ['GET', '/v1/crates/openings/unseen'],
      ['POST', `/v1/showroom/${COMMON}`],
      ['GET', '/v1/market/listings'],
      ['GET', '/v1/market/mine'],
      ['POST', '/v1/market/listings'],
      ['GET', `/v1/market/sales/${COMMON}`],
      ['GET', '/v1/wishlist'],
      ['PUT', `/v1/wishlist/${COMMON}`],
      ['GET', '/v1/watchlist'],
      ['GET', '/v1/seasons/s1'],
      ['POST', '/v1/seasons/s1/tiers/1/claim'],
      ['PUT', '/v1/profile'],
      ['GET', '/v1/profiles/someone'],
      ['POST', '/v1/blocks/someone'],
      ['POST', '/v1/reports'],
      ['POST', '/v1/entitlements/verify'],
      ['POST', '/v1/billing/apple/notifications'],
      ['POST', '/v1/billing/google/notifications'],
    ];
    for (const auth of [false, true]) {
      for (const [method, path] of disabled) {
        const res: Response = await fetch(`${h.url}${path}`, {
          method,
          headers: {
            'Content-Type': 'application/json',
            'Idempotency-Key': `key-${Math.random().toString(36).slice(2, 12)}`,
            ...(auth ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: method === 'GET' ? undefined : '{}',
        });
        const body = (await res.json()) as { error?: string };
        assert.deepEqual([res.status, body.error], [404, 'feature_disabled'], `${method} ${path}`);
      }
    }
    const cfg = (await (await fetch(`${h.url}/v1/config`)).json()) as { features: string[]; crates: unknown[]; seasons: unknown[] };
    assert.deepEqual(cfg.features, ['economy']);
    assert.deepEqual([cfg.crates, cfg.seasons], [[], []], 'disabled groups publish nothing');
    assert.equal((await fetch(`${h.url}/v1/me`, { headers: { Authorization: `Bearer ${token}` } })).status, 200);
  });

  it('knows every feature group', () => {
    assert.deepEqual([...FEATURES], ['economy', 'crates', 'marketplace', 'seasons', 'social', 'subscriptions']);
  });
});

describe('spend ceiling under stress', () => {
  it('never lets concurrent calls overshoot the daily ceiling', async () => {
    // Room for exactly three worst-case (1000 µ$) reservations.
    h = await startServer({ dailySpendUsd: 0.003, maxConcurrent: 50, perInstallPerMinute: 100, perIpPerMinute: 100 });
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    h.provider.impl = async () => {
      await gate;
      return (await import('./helpers.ts')).okResult;
    };
    const pending = Array.from({ length: 12 }, () => h!.post(uniqueImageBody()));
    await new Promise((r) => setTimeout(r, 50));
    release();
    const statuses = (await Promise.all(pending)).map((r) => r.status).sort();
    assert.deepEqual(statuses, [200, 200, 200, ...Array<number>(9).fill(503)]);
    assert.equal(h.provider.calls.length, 3);
    const usage = h.store.usage(h.clock.now());
    assert.equal(usage.reservedMicros, 0);
    assert.ok(usage.spentMicros <= 3000);
  });

  it('settles a timed-out call at the worst case, since it may have been billed', async () => {
    h = await startServer({ upstreamTimeoutMs: 20 });
    h.provider.impl = (signal) => new Promise((_, reject) => signal.addEventListener('abort', () => reject(new UpstreamError('unavailable', 'aborted'))));
    assert.equal((await h.post(uniqueImageBody())).status, 504);
    const usage = h.store.usage(h.clock.now());
    assert.deepEqual([usage.reservedMicros, usage.spentMicros], [0, h.provider.worstCaseMicros]);
  });

  it('settles an unexpected provider error at the worst case', async () => {
    h = await startServer();
    h.provider.impl = async () => {
      throw new Error('bug');
    };
    assert.equal((await h.post(uniqueImageBody())).status, 500);
    assert.equal(h.store.usage(h.clock.now()).spentMicros, h.provider.worstCaseMicros);
  });

  it('keeps an unsettled reservation counted after a crash and restart', () => {
    const dir = mkdtempSync(join(tmpdir(), 'vynr-spend-'));
    try {
      const path = join(dir, 'state.sqlite');
      const limits = { dailyRequests: 100, dailySpendMicros: 2000, monthlySpendMicros: 50_000_000 };
      const before = new QuotaStore(path);
      assert.equal(before.reserve(T0, 1500, limits).ok, true);
      before.close(); // the process dies before settling
      const after = new QuotaStore(path);
      assert.equal(after.usage(T0).reservedMicros, 1500);
      assert.deepEqual(after.reserve(T0, 1000, limits), { ok: false, reason: 'daily_spend' });
      after.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
