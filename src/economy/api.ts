import type {
  AchievementStatus,
  Collectible,
  CrateOdds,
  CrateOpening,
  DiscoveryClaim,
  EconomyConfig,
  Entitlements,
  LedgerEntry,
  Listing,
  Me,
  PityStatus,
  ProfileSettings,
  Provenance,
  PublicProfile,
  SeasonProgress,
  UnseenOpening,
} from './types';

/** An error answer from the economy server, with its machine-readable code (for example `insufficient_funds`). */
export class EconomyApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message?: string,
  ) {
    super(message ?? code);
    this.name = 'EconomyApiError';
  }

  /** True when the request may succeed if sent again unchanged (network, timeout, server error, rate limit). */
  get retryable(): boolean {
    return this.status === 0 || this.status === 429 || this.status >= 500;
  }
}

export interface EconomyApiOptions {
  baseUrl: string;
  /** Returns the bearer token, or null when there is no account yet. */
  token: () => string | null;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

type Method = 'GET' | 'POST' | 'PUT' | 'DELETE';

/**
 * Typed client for the authoritative economy API (docs/BACKEND.md). It sends
 * requests and returns the server's answers; it never computes balances,
 * odds, rewards or ownership itself. Writes that move VC or ownership take an
 * idempotency key from the caller, so a retry after a dropped connection
 * returns the original result instead of charging twice.
 */
export class EconomyApi {
  private readonly base: string;

  constructor(private readonly opts: EconomyApiOptions) {
    this.base = opts.baseUrl.replace(/\/+$/, '');
  }

  async request<T>(method: Method, path: string, init: { body?: unknown; key?: string; auth?: boolean; signal?: AbortSignal } = {}): Promise<T> {
    const headers: Record<string, string> = { Accept: 'application/json' };
    const token = this.opts.token();
    if (init.auth !== false) {
      if (!token) throw new EconomyApiError(401, 'no_account');
      headers.Authorization = `Bearer ${token}`;
    } else if (token) {
      // Public reads still identify the viewer so blocked sellers stay hidden.
      headers.Authorization = `Bearer ${token}`;
    }
    if (init.body !== undefined) headers['Content-Type'] = 'application/json';
    if (init.key) headers['Idempotency-Key'] = init.key;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.opts.timeoutMs ?? 15_000);
    const onAbort = () => controller.abort();
    init.signal?.addEventListener('abort', onAbort);
    let res: Response;
    try {
      res = await (this.opts.fetchImpl ?? fetch)(`${this.base}${path}`, {
        method,
        headers,
        body: init.body === undefined ? undefined : JSON.stringify(init.body),
        signal: controller.signal,
      });
    } catch {
      throw new EconomyApiError(0, controller.signal.aborted && !init.signal?.aborted ? 'timeout' : 'network');
    } finally {
      clearTimeout(timer);
      init.signal?.removeEventListener('abort', onAbort);
    }
    let json: unknown = null;
    try {
      json = await res.json();
    } catch {
      json = null;
    }
    if (!res.ok) {
      const err = (json ?? {}) as { error?: unknown; message?: unknown };
      throw new EconomyApiError(res.status, typeof err.error === 'string' ? err.error : `http_${res.status}`, typeof err.message === 'string' ? err.message : undefined);
    }
    if (json === null || typeof json !== 'object') throw new EconomyApiError(res.status, 'invalid_response');
    return json as T;
  }

  // ── Public ──
  config = () => this.request<EconomyConfig>('GET', '/v1/config', { auth: false });
  crateOdds = (crateId: string) => this.request<CrateOdds>('GET', `/v1/crates/${enc(crateId)}/odds`, { auth: false });
  provenance = (collectibleId: string) => this.request<Provenance>('GET', `/v1/collectibles/${enc(collectibleId)}`, { auth: false });
  publicProfile = (handle: string) => this.request<PublicProfile>('GET', `/v1/profiles/${enc(handle)}`, { auth: false });
  listings = (q: { vehicleId?: string; make?: string; rarity?: string; sort?: 'price_asc' | 'price_desc' | 'newest'; offset?: number } = {}) =>
    this.request<Listing[]>('GET', `/v1/market/listings${query(q)}`, { auth: false });
  saleHistory = (vehicleId: string) =>
    this.request<{ price: number; at: number }[]>('GET', `/v1/market/sales/${enc(vehicleId)}`, { auth: false });

  // ── Account ──
  createAccount = () => this.request<{ accountId: string; token: string }>('POST', '/v1/account', { auth: false, body: {} });
  deleteAccount = () => this.request<{ deleted: boolean }>('DELETE', '/v1/account');
  exportAccount = () => this.request<Record<string, unknown>>('GET', '/v1/account/export');
  me = () => this.request<Me>('GET', '/v1/me');
  ledger = (before?: number) => this.request<LedgerEntry[]>('GET', `/v1/wallet/ledger${query({ limit: 30, before })}`);

  // ── Discovery and inventory ──
  claimDiscovery = (recognitionId: string, vehicleId: string) =>
    this.request<DiscoveryClaim>('POST', '/v1/discoveries', { body: { recognitionId, vehicleId } });
  discoveries = () => this.request<{ id: string; vehicleId: string; first: number; rewardVc: number; xp: number; createdAt: number }[]>('GET', '/v1/discoveries');
  inventory = () => this.request<Collectible[]>('GET', '/v1/inventory');
  scrap = (collectibleId: string, key: string) =>
    this.request<{ refund: number; balance: number }>('POST', `/v1/collectibles/${enc(collectibleId)}/scrap`, { key, body: {} });

  // ── Crates and showroom ──
  /** Null for a crate without a pity rule (the server answers `{ ok: true }`). */
  pity = async (crateId: string): Promise<PityStatus | null> => {
    const r = await this.request<Partial<PityStatus>>('GET', `/v1/crates/${enc(crateId)}/pity`);
    return typeof r.after === 'number' && typeof r.openedSince === 'number' && r.minRarity ? (r as PityStatus) : null;
  };
  openCrate = (crateId: string, key: string) => this.request<CrateOpening>('POST', `/v1/crates/${enc(crateId)}/open`, { key, body: {} });
  unseenOpenings = () => this.request<UnseenOpening[]>('GET', '/v1/crates/openings/unseen');
  markSeen = (openingId: string) => this.request<{ ok: true }>('POST', `/v1/crates/openings/${enc(openingId)}/seen`, { body: {} });
  buyShowroom = (vehicleId: string, key: string) =>
    this.request<{ collectible: Collectible; price: number; balance: number }>('POST', `/v1/showroom/${enc(vehicleId)}`, { key, body: {} });

  // ── Market ──
  myListings = () => this.request<Listing[]>('GET', '/v1/market/mine');
  createListing = (collectibleId: string, price: number, key: string) =>
    this.request<{ listingId: string; price: number; fee: number }>('POST', '/v1/market/listings', { key, body: { collectibleId, price } });
  cancelListing = (listingId: string) => this.request<{ cancelled: boolean }>('DELETE', `/v1/market/listings/${enc(listingId)}`);
  buyListing = (listingId: string, expectedPrice: number, key: string) =>
    this.request<{ collectible: Collectible; price: number; balance: number }>('POST', `/v1/market/listings/${enc(listingId)}/buy`, {
      key,
      body: { expectedPrice },
    });
  wishlist = () => this.request<string[]>('GET', '/v1/wishlist');
  setWishlist = (vehicleId: string, on: boolean) => this.request<{ ok: true }>(on ? 'PUT' : 'DELETE', `/v1/wishlist/${enc(vehicleId)}`);
  watchlist = () => this.request<string[]>('GET', '/v1/watchlist');
  setWatch = (listingId: string, on: boolean) => this.request<{ ok: true }>(on ? 'PUT' : 'DELETE', `/v1/watchlist/${enc(listingId)}`);

  // ── Progression ──
  achievements = () => this.request<AchievementStatus[]>('GET', '/v1/achievements');
  claimAchievement = (id: string) =>
    this.request<{ achievementId: string; rewardVc: number; balance: number }>('POST', `/v1/achievements/${enc(id)}/claim`, { body: {} });
  season = (id: string) => this.request<SeasonProgress>('GET', `/v1/seasons/${enc(id)}`);
  claimSeasonTier = (id: string, tier: number, track: 'free' | 'premium') =>
    this.request<{ balance: number }>('POST', `/v1/seasons/${enc(id)}/tiers/${tier}/claim`, { body: { track } });
  buyCosmetic = (id: string) => this.request<{ cosmeticId: string; price: number; balance: number }>('POST', `/v1/cosmetics/${enc(id)}/buy`, { body: {} });

  // ── Social ──
  updateProfile = (patch: Partial<ProfileSettings>) => this.request<ProfileSettings>('PUT', '/v1/profile', { body: patch });
  block = (handle: string) => this.request<{ ok: true }>('POST', `/v1/blocks/${enc(handle)}`, { body: {} });
  report = (handle: string, reason: 'offensive_name' | 'harassment' | 'cheating' | 'other') =>
    this.request<{ reportId: string }>('POST', '/v1/reports', { body: { handle, reason } });

  // ── Subscriptions ──
  entitlements = () => this.request<Entitlements>('GET', '/v1/entitlements');
}

function enc(s: string): string {
  return encodeURIComponent(s);
}

function query(q: Record<string, string | number | undefined>): string {
  const parts = Object.entries(q)
    .filter(([, v]) => v !== undefined && v !== '')
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`);
  return parts.length ? `?${parts.join('&')}` : '';
}

/** Plain-language messages for the error codes the economy server returns. */
export function economyMessage(e: unknown): string {
  if (!(e instanceof EconomyApiError)) return 'Something went wrong. Try again.';
  const map: Record<string, string> = {
    network: 'Could not reach VYNR. Check your connection.',
    timeout: 'VYNR took too long to answer. Try again.',
    no_account: 'Your collector account is still being set up.',
    unauthorized: 'Your collector account could not be verified.',
    insufficient_vc: 'Not enough VYNR Credits.',
    watchlist_full: 'Your watchlist is full.',
    blocked: 'This collector is not available.',
    idempotency_key_reused: 'That request was already used. Try again.',
    feature_disabled: 'This feature is not available yet.',
    rate_limited: 'Too many requests. Wait a moment.',
    trade_hold: 'Newly acquired vehicles can be listed after 24 hours.',
    already_listed: 'This vehicle is already listed.',
    listed: 'Cancel the listing before scrapping this vehicle.',
    price_out_of_bounds: e.message !== e.code ? e.message : 'That price is outside the allowed range.',
    price_changed: 'The price changed. Check the listing again.',
    listing_unavailable: 'This listing is no longer available.',
    own_listing: 'You cannot buy your own listing.',
    account_too_new: 'Trading opens once your account is a day old.',
    needs_discoveries: 'Trading opens after 3 verified discoveries.',
    too_many_listings: 'You have the maximum number of active listings.',
    listing_rate_limited: 'Daily listing limit reached.',
    already_claimed: 'Already claimed.',
    not_complete: 'Not complete yet.',
    not_enough_xp: 'Not enough season XP yet.',
    black_required: 'This reward is part of VYNR Black.',
    already_owned: 'You already own this.',
    handle_taken: 'That handle is taken.',
    invalid_handle: 'Handles are 3 to 20 letters, numbers or underscores.',
    handle_required: 'Choose a handle before making your profile public.',
    crate_unavailable: 'This crate is not available right now.',
    billing_not_configured: 'Subscriptions are not available yet.',
    claim_expired: 'This identification is too old to register. Scan the car again.',
    not_supported_by_recognition: 'The vehicle you chose does not match what was recognised.',
    recognition_not_found: 'This identification could not be verified.',
    duplicate_image: 'This photo was already used for a discovery. Scan the car again.',
    not_on_server: 'This discovery is no longer on your collector account.',
  };
  return map[e.code] ?? (e.status >= 500 ? 'VYNR is having trouble right now.' : 'That did not work. Try again.');
}
