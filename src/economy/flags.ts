import type { ServerFeature } from './types';

/**
 * Client feature flags. A feature is shown only when the server reports it
 * enabled in `GET /v1/config` AND this build allows it. Anything that depends
 * on credentials VYNR does not have yet (store billing) stays hidden or shows a
 * plain "not available yet" state instead of a broken flow.
 *
 * `EXPO_PUBLIC_FEATURES` (comma list) narrows what this build may show; it can
 * never enable a feature the server has switched off.
 */
export type ClientFeature = ServerFeature | 'sharing';

export const ALL_CLIENT_FEATURES: readonly ClientFeature[] = ['economy', 'crates', 'marketplace', 'seasons', 'social', 'subscriptions', 'sharing'];

/** Private alpha: core economy and sharing only, matching the server's default `FEATURES=economy`. */
export const DEFAULT_CLIENT_FEATURES: readonly ClientFeature[] = ['economy', 'sharing'];

export function parseClientFeatures(raw: string | undefined): Set<ClientFeature> {
  if (!raw || !raw.trim()) return new Set(DEFAULT_CLIENT_FEATURES);
  const allowed = new Set<string>(ALL_CLIENT_FEATURES);
  return new Set(
    raw
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter((s): s is ClientFeature => allowed.has(s)),
  );
}

export function featureEnabled(feature: ClientFeature, server: readonly string[] | null, client: ReadonlySet<ClientFeature>): boolean {
  if (!client.has(feature)) return false;
  // Sharing a discovery card is entirely on the phone.
  if (feature === 'sharing') return true;
  if (!server) return false;
  if (!server.includes(feature)) return false;
  return feature === 'economy' || server.includes('economy');
}

/** Resolves the economy server: an explicit endpoint, else the recognition server (they run in one process). */
export function resolveEconomyEndpoint(env: { economy?: string; recognition?: string; mode?: string }, isDev: boolean): string | null {
  const pick = env.economy?.trim() || (env.mode?.trim().toLowerCase() === 'mock' ? '' : env.recognition?.trim()) || '';
  if (!pick) return null;
  if (/^https:\/\//i.test(pick)) return pick;
  return isDev && /^http:\/\//i.test(pick) ? pick : null;
}
