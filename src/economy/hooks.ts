import * as Crypto from 'expo-crypto';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';

import { economyMessage } from './api';
import type { ClaimState } from './claims';
import type { ClientFeature } from './flags';
import { type ConfigState, economy } from './runtime';

export function useEconomyConfig(): ConfigState {
  return useSyncExternalStore(economy.subscribe, economy.getConfigState, economy.getConfigState);
}

export function useFeature(feature: ClientFeature): boolean {
  const cfg = useEconomyConfig();
  void cfg; // re-render when the server config changes
  return economy.has(feature);
}

export function useAccountStatus() {
  return useSyncExternalStore(economy.account.subscribe, economy.account.getStatus, economy.account.getStatus);
}

export function useClaimState(encounterId: string | undefined): ClaimState | undefined {
  const get = useCallback(() => (encounterId ? economy.claims.stateFor(encounterId) : undefined), [encounterId]);
  return useSyncExternalStore(economy.claims.subscribe, get, get);
}

export type Remote<T> = { status: 'loading' } | { status: 'ready'; data: T } | { status: 'error'; message: string };

/**
 * Loads authenticated economy data and reloads on demand. Results from a
 * superseded load are ignored, so a quick refresh never shows stale data.
 */
export function useRemote<T>(load: () => Promise<T>, deps: unknown[] = [], when = true): [Remote<T>, () => void] {
  const [state, setState] = useState<Remote<T>>({ status: 'loading' });
  const [tick, setTick] = useState(0);
  const seq = useRef(0);
  useEffect(() => {
    // Nothing is requested for a feature that is switched off.
    if (!when) return;
    // A reload keeps showing the previous data until the new answer arrives.
    const mine = ++seq.current;
    load().then(
      (data) => mine === seq.current && setState({ status: 'ready', data }),
      (e: unknown) => mine === seq.current && setState({ status: 'error', message: economyMessage(e) }),
    );
  }, [tick, when, ...deps]); // eslint-disable-line react-hooks/exhaustive-deps
  return [state, useCallback(() => setTick((t) => t + 1), [])];
}

/** A new idempotency key for one user action (kept for retries of that same action). */
export function newIdempotencyKey(): string {
  return Crypto.randomUUID().replace(/-/g, '');
}
