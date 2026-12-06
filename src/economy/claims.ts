import { type EconomyApi, EconomyApiError } from './api';
import type { SecretStore } from './account';
import type { DiscoveryClaim } from './types';

/** Matches the server's claim window (`claimWindowMs`): a recognition can back a discovery for 30 minutes. */
export const CLAIM_WINDOW_MS = 30 * 60_000;
const QUEUE_KEY = 'vynr.economy.claims.v1';
const MAX_QUEUE = 20;
const RECOGNITION_ID = /^rec_[A-Za-z0-9_-]{8,40}$/;

export interface PendingClaim {
  encounterId: string;
  recognitionId: string;
  vehicleId: string;
  createdAt: number;
}

export type ClaimState =
  | { kind: 'pending' }
  | { kind: 'verified'; claim: DiscoveryClaim }
  /** The server did not accept the discovery; the local encounter stays, without server rewards. */
  | { kind: 'rejected'; code: string }
  | { kind: 'unavailable' };

export function isRecognitionId(v: unknown): v is string {
  return typeof v === 'string' && RECOGNITION_ID.test(v);
}

/**
 * Registers verified discoveries with the server. Each claim cites the
 * `recognitionId` the server issued for the cloud answer, so the server (not
 * the phone) decides whether the chosen vehicle is supported and what it is
 * worth. Claims survive a dropped connection or an app restart in a small
 * persisted queue and are retried until they succeed, are rejected, or the
 * server's 30-minute claim window has passed. The server refuses a second
 * claim of the same recognition, so a retry can never pay twice.
 */
export class ClaimQueue {
  private queue: PendingClaim[] = [];
  private loaded = false;
  private flushing: Promise<void> | null = null;
  private states = new Map<string, ClaimState>();
  private listeners = new Set<() => void>();

  constructor(
    private readonly store: SecretStore,
    private readonly api: () => EconomyApi,
    private readonly ensureAccount: () => Promise<string>,
    private readonly onUnauthorized: () => Promise<void>,
    private readonly now: () => number = () => Date.now(),
  ) {}

  subscribe = (l: () => void) => {
    this.listeners.add(l);
    return () => {
      this.listeners.delete(l);
    };
  };

  stateFor = (encounterId: string): ClaimState | undefined => this.states.get(encounterId);

  private emit() {
    this.listeners.forEach((l) => l());
  }

  private setState(encounterId: string, s: ClaimState) {
    this.states.set(encounterId, s);
    this.emit();
  }

  private async load() {
    if (this.loaded) return;
    this.loaded = true;
    try {
      const raw = await this.store.get(QUEUE_KEY);
      const parsed: unknown = raw ? JSON.parse(raw) : [];
      if (Array.isArray(parsed)) {
        this.queue = parsed.filter(
          (c): c is PendingClaim =>
            !!c && typeof c.encounterId === 'string' && isRecognitionId(c.recognitionId) && typeof c.vehicleId === 'string' && typeof c.createdAt === 'number',
        );
      }
    } catch {
      this.queue = [];
    }
  }

  private async save() {
    await this.store.set(QUEUE_KEY, JSON.stringify(this.queue)).catch(() => undefined);
  }

  /** Queues a claim and tries to send it at once. */
  async submit(claim: Omit<PendingClaim, 'createdAt'>): Promise<ClaimState> {
    if (!isRecognitionId(claim.recognitionId)) {
      this.setState(claim.encounterId, { kind: 'unavailable' });
      return { kind: 'unavailable' };
    }
    await this.load();
    this.queue = [...this.queue.filter((c) => c.encounterId !== claim.encounterId), { ...claim, createdAt: this.now() }].slice(-MAX_QUEUE);
    await this.save();
    this.setState(claim.encounterId, { kind: 'pending' });
    await this.flush();
    return this.states.get(claim.encounterId) ?? { kind: 'pending' };
  }

  /** Sends every queued claim once. Safe to call often (app start, foreground, after a scan). */
  flush(): Promise<void> {
    if (!this.flushing) {
      this.flushing = this.run().finally(() => {
        this.flushing = null;
      });
    }
    return this.flushing;
  }

  pendingCount(): number {
    return this.queue.length;
  }

  private async run() {
    await this.load();
    const keep: PendingClaim[] = [];
    for (const c of this.queue) {
      if (this.now() - c.createdAt > CLAIM_WINDOW_MS) {
        this.setState(c.encounterId, { kind: 'rejected', code: 'claim_expired' });
        continue;
      }
      try {
        await this.ensureAccount();
        const claim = await this.api().claimDiscovery(c.recognitionId, c.vehicleId);
        this.setState(c.encounterId, { kind: 'verified', claim });
      } catch (e) {
        if (e instanceof EconomyApiError && e.status === 401) {
          // The token no longer works; the recognition belonged to that account, so this claim cannot succeed.
          await this.onUnauthorized();
          this.setState(c.encounterId, { kind: 'rejected', code: 'unauthorized' });
        } else if (e instanceof EconomyApiError && !e.retryable) {
          this.setState(c.encounterId, { kind: 'rejected', code: e.code });
        } else {
          keep.push(c);
          this.setState(c.encounterId, { kind: 'pending' });
        }
      }
    }
    this.queue = keep;
    await this.save();
  }
}
