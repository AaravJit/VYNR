import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

import { AccountSession, type SecretStore } from './account';
import { EconomyApi, EconomyApiError } from './api';
import { ClaimQueue } from './claims';
import { type ClientFeature, featureEnabled, parseClientFeatures, resolveEconomyEndpoint } from './flags';
import type { EconomyConfig } from './types';

/** expo-secure-store (iOS Keychain, Android Keystore). Values are available only after first unlock and never sync to backups. */
export const secureStore: SecretStore = {
  async get(key) {
    if (Platform.OS === 'web') return null;
    return SecureStore.getItemAsync(key);
  },
  async set(key, value) {
    if (Platform.OS === 'web') return;
    await SecureStore.setItemAsync(key, value, { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY });
  },
  async remove(key) {
    if (Platform.OS === 'web') return;
    await SecureStore.deleteItemAsync(key);
  },
};

export type ConfigState = { kind: 'off' } | { kind: 'loading' } | { kind: 'ready'; config: EconomyConfig } | { kind: 'error'; message: string };

/**
 * One economy runtime per app: the API client, the anonymous account, the
 * discovery claim queue and the server's public config. Screens read it
 * through the hooks in `hooks.ts`; the recognition provider reads the token
 * from here so a cloud answer can carry a `recognitionId`.
 */
export class EconomyRuntime {
  readonly api: EconomyApi | null;
  readonly account: AccountSession;
  readonly claims: ClaimQueue;
  readonly clientFeatures: ReadonlySet<ClientFeature>;
  private configState: ConfigState;
  private listeners = new Set<() => void>();

  constructor(opts: { endpoint: string | null; secrets: SecretStore; clientFeatures: ReadonlySet<ClientFeature>; fetchImpl?: typeof fetch }) {
    this.clientFeatures = opts.clientFeatures;
    this.api = opts.endpoint ? new EconomyApi({ baseUrl: opts.endpoint, token: () => this.account.getToken(), fetchImpl: opts.fetchImpl }) : null;
    const api = () => {
      if (!this.api) throw new EconomyApiError(404, 'feature_disabled');
      return this.api;
    };
    this.account = new AccountSession(opts.secrets, api);
    // Claim storage is attached once the app database is open (AppProvider).
    this.claims = new ClaimQueue(opts.secrets, api, () => this.account.ensure(), () => this.account.forget());
    this.configState = this.api ? { kind: 'loading' } : { kind: 'off' };
  }

  subscribe = (l: () => void) => {
    this.listeners.add(l);
    return () => {
      this.listeners.delete(l);
    };
  };

  getConfigState = (): ConfigState => this.configState;

  private setConfig(s: ConfigState) {
    this.configState = s;
    this.listeners.forEach((l) => l());
  }

  get enabled(): boolean {
    return this.api !== null;
  }

  /** Feature flag check against the server's config and this build's allowlist. */
  has(feature: ClientFeature): boolean {
    if (feature === 'sharing') return featureEnabled('sharing', null, this.clientFeatures);
    const cfg = this.configState.kind === 'ready' ? this.configState.config : null;
    return featureEnabled(feature, cfg?.features ?? null, this.clientFeatures);
  }

  /** Loads the public config, the stored account, and retries queued claims. Never throws. */
  async start(): Promise<void> {
    if (!this.api) return;
    await this.account.load();
    await this.refreshConfig();
    if (this.has('economy')) void this.claims.flush();
  }

  async refreshConfig(): Promise<void> {
    if (!this.api) return;
    if (this.configState.kind !== 'ready') this.setConfig({ kind: 'loading' });
    try {
      this.setConfig({ kind: 'ready', config: await this.api.config() });
    } catch (e) {
      if (this.configState.kind !== 'ready') this.setConfig({ kind: 'error', message: e instanceof Error ? e.message : 'unavailable' });
    }
  }

  /** Runs an authenticated call, creating the account first if needed and forgetting a rejected token. */
  async authed<T>(fn: (api: EconomyApi) => Promise<T>): Promise<T> {
    if (!this.api || !this.has('economy')) throw new EconomyApiError(404, 'feature_disabled');
    await this.account.ensure();
    try {
      return await fn(this.api);
    } catch (e) {
      if (e instanceof EconomyApiError && e.status === 401) await this.account.forget();
      throw e;
    }
  }
}

function isDev(): boolean {
  return typeof __DEV__ !== 'undefined' && __DEV__;
}

export const economy = new EconomyRuntime({
  endpoint: resolveEconomyEndpoint(
    {
      economy: process.env.EXPO_PUBLIC_ECONOMY_ENDPOINT,
      recognition: process.env.EXPO_PUBLIC_RECOGNITION_ENDPOINT,
      mode: process.env.EXPO_PUBLIC_RECOGNITION_MODE,
    },
    isDev(),
  ),
  secrets: secureStore,
  clientFeatures: parseClientFeatures(process.env.EXPO_PUBLIC_FEATURES),
});
