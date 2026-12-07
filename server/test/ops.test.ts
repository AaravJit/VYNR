import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, utimesSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, it } from 'node:test';

import { backupDatabase, pruneBackups, verifyBackup } from '../src/backup.ts';
import { loadConfig } from '../src/config.ts';
import { EconomyStore } from '../src/economy/store.ts';
import { DEFAULT_ECONOMY } from '../src/economy/config.ts';
import { checkConfig, Metrics } from '../src/ops.ts';
import { catalog, discover } from './economyHelpers.ts';
import { type Harness, startServer, uniqueImageBody } from './helpers.ts';

let h: Harness | null = null;
afterEach(async () => {
  await h?.close();
  h = null;
});

const OPS = 'o'.repeat(40);

describe('operations', () => {
  it('keeps liveness separate from readiness', async () => {
    h = await startServer();
    assert.equal((await fetch(`${h.url}/health`)).status, 200);
    const ready = await fetch(`${h.url}/health/ready`);
    assert.equal(ready.status, 200);
    assert.deepEqual(await ready.json(), { ok: true });
  });

  it('hides the operator status without the token and reports latency, escalation and spend with it', async () => {
    h = await startServer({ opsToken: OPS });
    assert.equal((await fetch(`${h.url}/v1/ops/status`)).status, 404);
    assert.equal((await fetch(`${h.url}/v1/ops/status`, { headers: { Authorization: `Bearer ${'x'.repeat(40)}` } })).status, 404);
    await h.post(uniqueImageBody());
    const res = await fetch(`${h.url}/v1/ops/status`, { headers: { Authorization: `Bearer ${OPS}` } });
    assert.equal(res.status, 200);
    const body = (await res.json()) as { recognition: { recognitions: number; latencyMs: { samples: number } }; spend: { spentUsd: number; dailyLimitUsd: number } };
    assert.equal(body.recognition.recognitions, 1);
    assert.equal(body.recognition.latencyMs.samples, 1);
    assert.equal(body.spend.dailyLimitUsd, 2);
    assert.ok(body.spend.spentUsd > 0);
    assert.ok(!JSON.stringify(body).includes('a'.repeat(32)), 'no install ids in operator output');
  });

  it('is disabled entirely when no operator token is configured', async () => {
    h = await startServer({ opsToken: null });
    assert.equal((await fetch(`${h.url}/v1/ops/status`, { headers: { Authorization: 'Bearer ' } })).status, 404);
  });

  it('computes escalation rate and cost per answer', () => {
    const m = new Metrics(0);
    m.recordModelAnswer(800, [{ costMicros: 1000 }], true);
    m.recordModelAnswer(2400, [{ costMicros: 1000 }, { costMicros: 5000 }], true);
    m.recordModelAnswer(600, [{ costMicros: 900 }], false);
    m.recordCacheHit();
    const s = m.snapshot();
    assert.equal(s.recognitions, 3);
    assert.equal(s.escalations, 1);
    assert.ok(Math.abs(s.escalationRate! - 1 / 3) < 1e-9);
    assert.equal(s.noVehicle, 1);
    assert.equal(s.cacheHits, 1);
    assert.equal(s.latencyMs.max, 2400);
    assert.ok(Math.abs(s.costUsdPerModelAnswer! - 0.0079 / 3) < 1e-9);
  });
});

describe('configuration checks', () => {
  const base = { ANTHROPIC_API_KEY: 'k' };
  it('refuses a daily ceiling above the owner limit without written approval', () => {
    const cfg = loadConfig({ ...base, DAILY_SPEND_LIMIT_USD: '5' });
    assert.equal(checkConfig(cfg, { ...base }).errors.length, 1);
    assert.deepEqual(checkConfig(cfg, { ...base, SPEND_LIMIT_OWNER_APPROVED: 'yes' }).errors, []);
    assert.deepEqual(checkConfig(loadConfig(base), base).errors, []);
  });

  it('is stricter in production', () => {
    const env = { ...base, NODE_ENV: 'production' };
    const errors = checkConfig({ ...loadConfig(env), stateFile: ':memory:' }, env).errors.join(' ');
    assert.match(errors, /persistent volume/);
    assert.match(errors, /TRUST_PROXY/);
    assert.deepEqual(checkConfig(loadConfig({ ...env, TRUST_PROXY: '1' }), { ...env, TRUST_PROXY: '1' }).errors, []);
  });

  it('requires a key and a strong operator token', () => {
    assert.match(checkConfig(loadConfig({}), {}).errors.join(), /ANTHROPIC_API_KEY/);
    assert.match(checkConfig(loadConfig({ ...base, OPS_TOKEN: 'short' }), base).errors.join(), /OPS_TOKEN/);
  });
});

describe('backups', () => {
  it('makes a checked copy that restores with the same data, and prunes old copies', () => {
    const dir = mkdtempSync(join(tmpdir(), 'vynr-backup-'));
    try {
      const src = join(dir, 'vynr-economy.sqlite');
      const s = new EconomyStore(src, { catalog, config: DEFAULT_ECONOMY });
      const { accountId } = s.createAccount(Date.now());
      discover(s, accountId, 'toyota-corolla-e210', Date.now());
      const balance = s.balanceOf(accountId);
      const r = backupDatabase(src, join(dir, 'b'), new Date('2026-12-01T00:00:00Z'));
      s.close();
      assert.equal(r.integrity, 'ok');
      assert.equal(verifyBackup(r.file), 'ok');
      const restored = new EconomyStore(r.file, { catalog, config: DEFAULT_ECONOMY });
      assert.equal(restored.balanceOf(accountId), balance);
      assert.deepEqual(restored.checkInvariants(), []);
      restored.close();

      for (let i = 0; i < 5; i++) backupDatabase(src, join(dir, 'b'), new Date(Date.UTC(2026, 10, i + 1)));
      const old = Date.now() / 1000 - 90 * 86400;
      utimesSync(r.file, old, old);
      const removed = pruneBackups(join(dir, 'b'), 'vynr-economy', 30);
      assert.equal(removed.length, 1);
      assert.equal(existsSync(r.file), false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('refuses to back up a missing database', () => {
    assert.throws(() => backupDatabase('/nonexistent/x.sqlite', tmpdir()), /No database/);
  });
});
