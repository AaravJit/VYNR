/**
 * Prompt 5 regressions for the discovery claim queue: load and flush races,
 * persistence across restarts, lost responses, receipts and reconciliation.
 * Every test controls timing with explicit deferred promises, so none depends
 * on real time or scheduling luck.
 */
import type { SecretStore } from '@/economy/account';
import { EconomyApiError, type EconomyApi } from '@/economy/api';
import { ClaimQueue, type ClaimStorage, LEGACY_QUEUE_KEY, MemoryClaimStorage, type PendingClaim, SqlClaimStorage } from '@/economy/claims';
import type { DiscoveryClaim } from '@/economy/types';
import { migrate } from '@/db/migrations';
import { GameRepository } from '@/db/repository';

import { NodeSqlDriver } from '../helpers/nodeDriver';

const REC1 = 'rec_aaaaaaaa11111111';
const REC2 = 'rec_bbbbbbbb22222222';

function deferred<T = void>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const tick = () => new Promise((r) => setImmediate(r));

/**
 * A fake server with the real server's rules: one discovery per recognition,
 * a retry of the same claim returns the stored receipt, rewards are paid once.
 */
function fakeServer() {
  const claimed = new Map<string, DiscoveryClaim>();
  let balance = 0;
  let n = 0;
  const gates: { promise: Promise<void> }[] = [];
  const server = {
    claimed,
    get balance() {
      return balance;
    },
    sent: [] as string[],
    /** When set, the next request waits on this gate before the server processes it. */
    gateNext(): ReturnType<typeof deferred<void>> {
      const d = deferred<void>();
      gates.push(d);
      return d;
    },
    /** When true, the server processes the claim but the response is lost. */
    loseResponse: false,
    offline: false,
    api: {
      claimDiscovery: async (recognitionId: string, vehicleId: string) => {
        server.sent.push(recognitionId);
        const gate = gates.shift();
        if (gate) await gate.promise;
        if (server.offline) throw new EconomyApiError(0, 'network');
        const prior = claimed.get(recognitionId);
        let receipt: DiscoveryClaim;
        if (prior) {
          receipt = { ...prior, replayed: true };
        } else {
          balance += 25;
          receipt = { discoveryId: `disc_${++n}`, vehicleId, first: n === 1, rewardVc: 25, xp: 25, balance, collectible: null, number: n, replayed: false };
          claimed.set(recognitionId, receipt);
        }
        if (server.loseResponse) throw new EconomyApiError(0, 'network');
        return receipt;
      },
      discoveries: async () => {
        if (server.offline) throw new EconomyApiError(0, 'network');
        return [...claimed.values()].map((c) => ({ id: c.discoveryId, vehicleId: c.vehicleId, first: 1, rewardVc: c.rewardVc, xp: c.xp, createdAt: 0 }));
      },
    } as unknown as EconomyApi,
  };
  return server;
}

function queue(server: ReturnType<typeof fakeServer>, storage: ClaimStorage | undefined, legacy: SecretStore | null = null, now = () => 1_000_000) {
  return new ClaimQueue(legacy, () => server.api, async () => 'account', async () => undefined, now, storage);
}

const claim = (encounterId: string, recognitionId = REC1) => ({ encounterId, recognitionId, vehicleId: 'toyota-corolla-e210' });

describe('claim queue races', () => {
  it('loads stored claims once, even when submit and flush start before loading finishes', async () => {
    const storage = new MemoryClaimStorage();
    storage.pending = [{ ...claim('e-old', REC2), createdAt: 999_000 }];
    const slowLoad = deferred<PendingClaim[]>();
    const original = storage.loadPending.bind(storage);
    let loads = 0;
    storage.loadPending = async () => {
      loads++;
      await slowLoad.promise;
      return original();
    };
    const server = fakeServer();
    const q = queue(server, storage);
    const submitted = q.submit(claim('e-new'));
    const flushed = q.flush();
    await tick();
    slowLoad.resolve([]);
    await Promise.all([submitted, flushed]);
    expect(loads).toBe(1);
    expect(new Set(server.sent)).toEqual(new Set([REC1, REC2]));
    expect(q.stateFor('e-new')?.kind).toBe('verified');
    expect(q.stateFor('e-old')?.kind).toBe('verified');
    expect(storage.pending).toEqual([]);
  });

  it('sends a claim submitted while another flush is in flight, in the same call', async () => {
    const server = fakeServer();
    const storage = new MemoryClaimStorage();
    const q = queue(server, storage);
    const gate = server.gateNext();
    const first = q.submit(claim('e1', REC1));
    await tick();
    const second = q.submit(claim('e2', REC2));
    await tick();
    gate.resolve();
    expect((await second).kind).toBe('verified');
    expect((await first).kind).toBe('verified');
    expect(storage.pending).toEqual([]);
    expect(server.balance).toBe(50);
  });

  it('does not drop a claim that was added while a failing flush was running', async () => {
    const server = fakeServer();
    const storage = new MemoryClaimStorage();
    const q = queue(server, storage);
    server.offline = true;
    const gate = server.gateNext();
    const first = q.submit(claim('e1', REC1));
    await tick();
    const second = q.submit(claim('e2', REC2));
    await tick();
    gate.resolve();
    await Promise.all([first, second]);
    expect(storage.pending.map((c) => c.encounterId).sort()).toEqual(['e1', 'e2']);
    server.offline = false;
    await q.flush();
    expect(storage.pending).toEqual([]);
    expect(server.balance).toBe(50);
  });

  it('waits for storage to be attached instead of losing early claims', async () => {
    const server = fakeServer();
    const q = queue(server, undefined);
    const pending = q.submit(claim('e1'));
    await tick();
    expect(server.sent).toEqual([]);
    const storage = new MemoryClaimStorage();
    q.attach(storage);
    expect((await pending).kind).toBe('verified');
  });
});

describe('restarts and lost responses', () => {
  it('resends after a lost response and shows the original receipt, paid once', async () => {
    const server = fakeServer();
    const storage = new MemoryClaimStorage();
    server.loseResponse = true;
    const before = queue(server, storage);
    expect((await before.submit(claim('e1'))).kind).toBe('pending');
    expect(server.balance).toBe(25);
    // The app is killed and started again.
    server.loseResponse = false;
    const after = queue(server, storage);
    await after.flush();
    const state = after.stateFor('e1');
    expect(state).toMatchObject({ kind: 'verified', claim: { discoveryId: 'disc_1', replayed: true } });
    expect(server.balance).toBe(25);
    expect(storage.pending).toEqual([]);
  });

  it('shows a verified discovery after a restart without asking the server', async () => {
    const server = fakeServer();
    const storage = new MemoryClaimStorage();
    await queue(server, storage).submit(claim('e1'));
    server.offline = true;
    const after = queue(server, storage);
    await after.init();
    expect(after.stateFor('e1')).toMatchObject({ kind: 'verified', claim: { discoveryId: 'disc_1' } });
    // Registering the same encounter again does not send anything.
    const sent = server.sent.length;
    expect((await after.submit(claim('e1'))).kind).toBe('verified');
    expect(server.sent.length).toBe(sent);
  });

  it('reconciles receipts with the server and keeps them when offline', async () => {
    const server = fakeServer();
    const storage = new MemoryClaimStorage();
    const q = queue(server, storage);
    await q.submit(claim('e1', REC1));
    await q.submit(claim('e2', REC2));
    server.offline = true;
    expect(await queue(server, storage).reconcile()).toBeNull();
    expect(storage.receipts.size).toBe(2);
    server.offline = false;
    server.claimed.delete(REC2); // e.g. the account was deleted and recreated
    const after = queue(server, storage);
    expect(await after.reconcile()).toEqual({ kept: 1, removed: 1 });
    expect(after.stateFor('e2')).toEqual({ kind: 'rejected', code: 'not_on_server' });
    expect([...storage.receipts.keys()]).toEqual(['e1']);
  });

  it('moves a Prompt 4 keychain queue into storage and removes the old key', async () => {
    const data = new Map([[LEGACY_QUEUE_KEY, JSON.stringify([{ ...claim('e-legacy'), createdAt: 999_500 }, { bogus: true }])]]);
    const legacy: SecretStore = {
      get: async (k) => data.get(k) ?? null,
      set: async (k, v) => void data.set(k, v),
      remove: async (k) => void data.delete(k),
    };
    const server = fakeServer();
    const storage = new MemoryClaimStorage();
    const q = queue(server, storage, legacy);
    await q.flush();
    expect(q.stateFor('e-legacy')?.kind).toBe('verified');
    expect(data.has(LEGACY_QUEUE_KEY)).toBe(false);
  });

  it('forgets local claims and receipts on Delete all data', async () => {
    const server = fakeServer();
    const storage = new MemoryClaimStorage();
    const q = queue(server, storage);
    await q.submit(claim('e1'));
    await q.clearLocal();
    expect(q.stateFor('e1')).toBeUndefined();
    expect(storage.receipts.size).toBe(0);
  });
});

describe('SQLite claim storage', () => {
  it('round-trips claims and receipts through migration 3 and is wiped with all data', async () => {
    const db = NodeSqlDriver.open();
    await migrate(db);
    const storage = new SqlClaimStorage(db);
    const server = fakeServer();
    server.offline = true;
    await queue(server, storage).submit(claim('e1', REC1));
    expect(await storage.loadPending()).toEqual([{ ...claim('e1', REC1), createdAt: 1_000_000 }]);
    server.offline = false;
    const q = queue(server, storage);
    await q.flush();
    expect(await storage.loadPending()).toEqual([]);
    const receipts = await storage.loadReceipts();
    expect(receipts.map((r) => [r.encounterId, r.claim.discoveryId])).toEqual([['e1', 'disc_1']]);
    await new GameRepository(db).wipeAll();
    expect(await storage.loadReceipts()).toEqual([]);
  });
});
