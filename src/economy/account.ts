import { type EconomyApi, EconomyApiError } from './api';

/** Small async key-value store for secrets (expo-secure-store on the phone, a Map in tests). */
export interface SecretStore {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
  remove(key: string): Promise<void>;
}

export const TOKEN_KEY = 'vynr.economy.token.v1';
const TOKEN = /^[A-Za-z0-9_-]{20,100}$/;

export type AccountStatus = 'unknown' | 'none' | 'creating' | 'ready' | 'error';

/**
 * The player's anonymous collector account. The bearer token is created by
 * the server, shown once, and kept only in the platform keychain/keystore
 * (never in SQLite, logs or `EXPO_PUBLIC_*`). There is no sign-in: losing the
 * token means starting a new collector account, which is documented in the
 * privacy notes. Creation is de-duplicated so concurrent callers share one
 * request.
 */
export class AccountSession {
  private token: string | null = null;
  private status: AccountStatus = 'unknown';
  private creating: Promise<string> | null = null;
  private listeners = new Set<() => void>();

  constructor(
    private readonly secrets: SecretStore,
    private readonly api: () => EconomyApi,
  ) {}

  subscribe = (l: () => void) => {
    this.listeners.add(l);
    return () => {
      this.listeners.delete(l);
    };
  };

  private set(status: AccountStatus, token: string | null) {
    this.status = status;
    this.token = token;
    this.listeners.forEach((l) => l());
  }

  getToken = (): string | null => this.token;
  getStatus = (): AccountStatus => this.status;

  /** Loads a stored token. A malformed value is discarded. */
  async load(): Promise<void> {
    let stored: string | null = null;
    try {
      stored = await this.secrets.get(TOKEN_KEY);
    } catch {
      stored = null;
    }
    if (stored && TOKEN.test(stored)) this.set('ready', stored);
    else {
      if (stored) await this.secrets.remove(TOKEN_KEY).catch(() => undefined);
      this.set('none', null);
    }
  }

  /** Returns a token, creating the anonymous account on first use. */
  async ensure(): Promise<string> {
    if (this.status === 'unknown') await this.load();
    if (this.token) return this.token;
    if (!this.creating) {
      this.set('creating', null);
      this.creating = (async () => {
        try {
          const { token } = await this.api().createAccount();
          if (!TOKEN.test(token)) throw new EconomyApiError(200, 'invalid_response');
          await this.secrets.set(TOKEN_KEY, token);
          this.set('ready', token);
          return token;
        } catch (e) {
          this.set('error', null);
          throw e;
        } finally {
          this.creating = null;
        }
      })();
    }
    return this.creating;
  }

  /**
   * Called when the server rejects the token (account deleted or token
   * revoked). The token is forgotten so the next action starts a fresh
   * account instead of failing forever.
   */
  async forget(): Promise<void> {
    await this.secrets.remove(TOKEN_KEY).catch(() => undefined);
    this.set('none', null);
  }
}
