import type { SqlDriver } from '@/db/driver';

import { type EconomyApi, EconomyApiError } from './api';
import type { SecretStore } from './account';
import type { DiscoveryClaim } from './types';

/** Matches the server's claim window (`claimWindowMs`): a recognition can back a discovery for 30 minutes. */
export const CLAIM_WINDOW_MS = 30 * 60_000;
/** Where Prompt 4 builds kept the queue. Moved into SQLite on first start, then removed. */
export const LEGACY_QUEUE_KEY = 'vynr.economy.claims.v1';
const MAX_QUEUE = 20;
const MAX_RECEIPTS = 500;
const RECOGNITION_ID = /^rec_[A-Za-z0-9_-]{8,40}$/;

export interface PendingClaim {
  encounterId: string;
  recognitionId: string;
  vehicleId: string;
  createdAt: number;
}

/** A server receipt for a verified discovery, kept on the phone so the reveal survives a restart. */
export interface StoredReceipt {
  encounterId: string;
  claim: DiscoveryClaim;
  verifiedAt: number;
}

export type ClaimState =
  | { kind: 'pending' }
  | { kind: 'verified'; claim: DiscoveryClaim }
  /** The server did not accept the discovery; the local encounter stays, without server rewards. */
  | { kind: 'rejected'; code: string }
  | { kind: 'unavailable' };

/** Persistence for the queue and receipts. Neither holds a secret, so they live in SQLite, not the keychain. */
export interface ClaimStorage {
  loadPending(): Promise<PendingClaim[]>;
  savePending(queue: PendingClaim[]): Promise<void>;
  loadReceipts(): Promise<StoredReceipt[]>;
  saveReceipt(receipt: StoredReceipt): Promise<void>;
  removeReceipt(encounterId: string): Promise<void>;
  clear(): Promise<void>;
}

export function isRecognitionId(v: unknown): v is string {
  return typeof v === 'string' && RECOGNITION_ID.test(v);
}

function isPending(c: unknown): c is PendingClaim {
  const p = c as PendingClaim;
  return !!p && typeof p.encounterId === 'string' && isRecognitionId(p.recognitionId) && typeof p.vehicleId === 'string' && typeof p.createdAt === 'number';
}

const sameClaim = (a: PendingClaim, b: PendingClaim) => a.encounterId === b.encounterId && a.recognitionId === b.recognitionId;

/**
 * Registers verified discoveries with the server. Each claim cites the
 * `recognitionId` the server issued for the cloud answer, so the server (not
 * the phone) decides whether the chosen vehicle is supported and what it is
 * worth.
 *
 * Reliability rules:
 * - A claim is written to storage before it is sent, and removed only after
 *   the server's verdict is final, so a crash or a lost response leads to a
 *   resend. The server answers a resend with the original receipt
 *   (`replayed: true`) and never pays twice.
 * - Receipts are stored before the pending claim is removed, so the reveal
 *   still shows "verified" after a restart. `reconcile()` drops receipts the
 *   server no longer knows (for example after the account was deleted).
 * - Loading happens once (a shared promise), every change to the queue is
 *   serialised, and a flush started while another is running runs again
 *   afterwards, so a claim added mid-flush is neither lost nor left waiting.
 */
export class ClaimQueue {
  private queue: PendingClaim[] = [];
  private receipts = new Map<string, StoredReceipt>();
  private states = new Map<string, ClaimState>();
  private listeners = new Set<() => void>();
  private storage: ClaimStorage | null = null;
  private attached!: () => void;
  private readonly ready = new Promise<void>((r) => (this.attached = r));
  private loading: Promise<void> | null = null;
  private lock: Promise<unknown> = Promise.resolve();
  private flushing: Promise<void> | null = null;
  private rerun = false;

  constructor(
    private readonly legacy: SecretStore | null,
    private readonly api: () => EconomyApi,
    private readonly ensureAccount: () => Promise<string>,
    private readonly onUnauthorized: () => Promise<void>,
    private readonly now: () => number = () => Date.now(),
    storage?: ClaimStorage,
  ) {
    if (storage) this.attach(storage);
  }

  /** Connects storage once the app database is open. Claims submitted earlier wait for it. */
  attach(storage: ClaimStorage): void {
    if (this.storage) return;
    this.storage = storage;
    this.attached();
  }

  subscribe = (l: () => void) => {
    this.listeners.add(l);
    return () => {
      this.listeners.delete(l);
    };
  };

  stateFor = (encounterId: string): ClaimState | undefined => this.states.get(encounterId);

  pendingCount(): number {
    return this.queue.length;
  }

  private emit() {
    this.listeners.forEach((l) => l());
  }

  private setState(encounterId: string, s: ClaimState) {
    this.states.set(encounterId, s);
    this.emit();
  }

  /** Runs `fn` after every earlier queue change has finished. */
  private serial<T>(fn: () => Promise<T>): Promise<T> {
    const next = this.lock.then(fn, fn);
    this.lock = next.catch(() => undefined);
    return next;
  }

  private load(): Promise<void> {
    this.loading ??= this.ready.then(async () => {
      const storage = this.storage!;
      const [pending, receipts] = await Promise.all([storage.loadPending().catch(() => []), storage.loadReceipts().catch(() => [])]);
      for (const r of receipts) {
        this.receipts.set(r.encounterId, r);
        this.states.set(r.encounterId, { kind: 'verified', claim: r.claim });
      }
      let queue = pending.filter(isPending);
      const legacy = await this.legacy?.get(LEGACY_QUEUE_KEY).catch(() => null);
      if (legacy) {
        try {
          const parsed: unknown = JSON.parse(legacy);
          if (Array.isArray(parsed)) queue = [...queue, ...parsed.filter(isPending).filter((c) => !queue.some((q) => sameClaim(q, c)))];
        } catch {
          // A corrupt legacy queue is dropped; those claims expire on the server anyway.
        }
      }
      this.queue = queue.filter((c) => !this.receipts.has(c.encounterId)).slice(-MAX_QUEUE);
      for (const c of this.queue) this.states.set(c.encounterId, { kind: 'pending' });
      if (legacy) {
        await storage.savePending(this.queue).catch(() => undefined);
        await this.legacy?.remove(LEGACY_QUEUE_KEY).catch(() => undefined);
      }
      this.emit();
    });
    return this.loading;
  }

  /** Waits until stored claims and receipts are loaded. */
  async init(): Promise<void> {
    await this.load();
  }

  /** Queues a claim, persists it, and tries to send it at once. */
  async submit(claim: Omit<PendingClaim, 'createdAt'>): Promise<ClaimState> {
    if (!isRecognitionId(claim.recognitionId)) {
      this.setState(claim.encounterId, { kind: 'unavailable' });
      return { kind: 'unavailable' };
    }
    await this.load();
    const known = this.receipts.get(claim.encounterId);
    if (known) return { kind: 'verified', claim: known.claim };
    await this.serial(async () => {
      this.queue = [...this.queue.filter((c) => c.encounterId !== claim.encounterId), { ...claim, createdAt: this.now() }].slice(-MAX_QUEUE);
      await this.storage!.savePending(this.queue).catch(() => undefined);
    });
    this.setState(claim.encounterId, { kind: 'pending' });
    await this.flush();
    return this.states.get(claim.encounterId) ?? { kind: 'pending' };
  }

  /**
   * Sends every queued claim. Safe to call often (app start, foreground, after
   * a scan). If a flush is already running, it runs once more when it ends, and
   * the returned promise covers that second pass.
   */
  flush(): Promise<void> {
    if (this.flushing) {
      this.rerun = true;
      return this.flushing;
    }
    this.flushing = (async () => {
      do {
        this.rerun = false;
        await this.run();
      } while (this.rerun);
    })().finally(() => {
      this.flushing = null;
    });
    return this.flushing;
  }

  private async run() {
    await this.load();
    const batch = [...this.queue];
    const done: PendingClaim[] = [];
    for (const c of batch) {
      if (this.now() - c.createdAt > CLAIM_WINDOW_MS) {
        done.push(c);
        this.setState(c.encounterId, { kind: 'rejected', code: 'claim_expired' });
        continue;
      }
      try {
        await this.ensureAccount();
        const claim = await this.api().claimDiscovery(c.recognitionId, c.vehicleId);
        const receipt: StoredReceipt = { encounterId: c.encounterId, claim, verifiedAt: this.now() };
        // The receipt is saved before the claim leaves the queue: a crash in between causes a resend, which the server answers with this receipt.
        await this.serial(async () => {
          this.receipts.set(c.encounterId, receipt);
          await this.storage!.saveReceipt(receipt).catch(() => undefined);
          await this.trimReceipts();
        });
        done.push(c);
        this.setState(c.encounterId, { kind: 'verified', claim });
      } catch (e) {
        if (e instanceof EconomyApiError && e.status === 401) {
          // The token no longer works; the recognition belonged to that account, so this claim cannot succeed.
          await this.onUnauthorized();
          done.push(c);
          this.setState(c.encounterId, { kind: 'rejected', code: 'unauthorized' });
        } else if (e instanceof EconomyApiError && !e.retryable) {
          done.push(c);
          this.setState(c.encounterId, { kind: 'rejected', code: e.code });
        } else {
          this.setState(c.encounterId, { kind: 'pending' });
        }
      }
    }
    if (done.length === 0) return;
    // Remove only what this pass finished; claims added or replaced meanwhile stay.
    await this.serial(async () => {
      this.queue = this.queue.filter((q) => !done.some((d) => sameClaim(d, q) && d.createdAt === q.createdAt));
      await this.storage!.savePending(this.queue).catch(() => undefined);
    });
  }

  private async trimReceipts() {
    if (this.receipts.size <= MAX_RECEIPTS) return;
    const oldest = [...this.receipts.values()].sort((a, b) => a.verifiedAt - b.verifiedAt).slice(0, this.receipts.size - MAX_RECEIPTS);
    for (const r of oldest) {
      this.receipts.delete(r.encounterId);
      await this.storage!.removeReceipt(r.encounterId).catch(() => undefined);
    }
  }

  /**
   * Checks stored receipts against the server's discovery list after a
   * restart. Receipts the server no longer has (the account was deleted or
   * replaced) are removed and their reveal no longer claims "verified". Does
   * nothing if the list cannot be fetched.
   */
  async reconcile(): Promise<{ kept: number; removed: number } | null> {
    await this.load();
    if (this.receipts.size === 0) return { kept: 0, removed: 0 };
    let server: { id: string }[];
    try {
      server = await this.api().discoveries();
    } catch {
      return null;
    }
    const ids = new Set(server.map((d) => d.id));
    let removed = 0;
    await this.serial(async () => {
      for (const r of [...this.receipts.values()]) {
        if (ids.has(r.claim.discoveryId)) continue;
        this.receipts.delete(r.encounterId);
        this.states.set(r.encounterId, { kind: 'rejected', code: 'not_on_server' });
        await this.storage!.removeReceipt(r.encounterId).catch(() => undefined);
        removed++;
      }
    });
    if (removed) this.emit();
    return { kept: this.receipts.size, removed };
  }

  /** Forgets every local claim and receipt (used by "Delete all data"). */
  async clearLocal(): Promise<void> {
    await this.load();
    await this.serial(async () => {
      this.queue = [];
      this.receipts.clear();
      this.states.clear();
      await this.storage!.clear().catch(() => undefined);
    });
    this.emit();
  }
}

/** SQLite storage in the app database (tables from migration 3). */
export class SqlClaimStorage implements ClaimStorage {
  constructor(private readonly db: SqlDriver) {}

  async loadPending(): Promise<PendingClaim[]> {
    const rows = await this.db.all<{ encounter_id: string; recognition_id: string; vehicle_id: string; created_at: number }>(
      'SELECT encounter_id, recognition_id, vehicle_id, created_at FROM pending_claims ORDER BY created_at',
    );
    return rows.map((r) => ({ encounterId: r.encounter_id, recognitionId: r.recognition_id, vehicleId: r.vehicle_id, createdAt: r.created_at }));
  }

  async savePending(queue: PendingClaim[]): Promise<void> {
    await this.db.transaction(async (tx) => {
      await tx.run('DELETE FROM pending_claims');
      for (const c of queue) {
        await tx.run('INSERT INTO pending_claims (encounter_id, recognition_id, vehicle_id, created_at) VALUES (?, ?, ?, ?)', [
          c.encounterId,
          c.recognitionId,
          c.vehicleId,
          c.createdAt,
        ]);
      }
    });
  }

  async loadReceipts(): Promise<StoredReceipt[]> {
    const rows = await this.db.all<{ encounter_id: string; receipt_json: string; verified_at: number }>(
      'SELECT encounter_id, receipt_json, verified_at FROM discovery_receipts ORDER BY verified_at',
    );
    const out: StoredReceipt[] = [];
    for (const r of rows) {
      try {
        const claim = JSON.parse(r.receipt_json) as DiscoveryClaim;
        if (typeof claim?.discoveryId === 'string') out.push({ encounterId: r.encounter_id, claim, verifiedAt: r.verified_at });
      } catch {
        // Skip a corrupt row; reconcile cannot restore it, and the encounter itself is unaffected.
      }
    }
    return out;
  }

  async saveReceipt(r: StoredReceipt): Promise<void> {
    await this.db.run(
      `INSERT INTO discovery_receipts (encounter_id, discovery_id, receipt_json, verified_at) VALUES (?, ?, ?, ?)
       ON CONFLICT(encounter_id) DO UPDATE SET discovery_id = excluded.discovery_id, receipt_json = excluded.receipt_json, verified_at = excluded.verified_at`,
      [r.encounterId, r.claim.discoveryId, JSON.stringify(r.claim), r.verifiedAt],
    );
  }

  async removeReceipt(encounterId: string): Promise<void> {
    await this.db.run('DELETE FROM discovery_receipts WHERE encounter_id = ?', [encounterId]);
  }

  async clear(): Promise<void> {
    await this.db.transaction(async (tx) => {
      await tx.run('DELETE FROM pending_claims');
      await tx.run('DELETE FROM discovery_receipts');
    });
  }
}

/** In-memory storage, used when the app database could not open and in tests. */
export class MemoryClaimStorage implements ClaimStorage {
  pending: PendingClaim[] = [];
  receipts = new Map<string, StoredReceipt>();
  async loadPending() {
    return [...this.pending];
  }
  async savePending(q: PendingClaim[]) {
    this.pending = [...q];
  }
  async loadReceipts() {
    return [...this.receipts.values()];
  }
  async saveReceipt(r: StoredReceipt) {
    this.receipts.set(r.encounterId, r);
  }
  async removeReceipt(id: string) {
    this.receipts.delete(id);
  }
  async clear() {
    this.pending = [];
    this.receipts.clear();
  }
}
