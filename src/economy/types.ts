import type { Rarity } from '@/domain/types';

/**
 * Shapes returned by the VYNR economy server (`server/src/economy/routes.ts`).
 * The server is authoritative for VC, ownership, crates, the market and
 * entitlements; the app only displays these and never computes them.
 */
export type ServerFeature = 'economy' | 'crates' | 'marketplace' | 'seasons' | 'social' | 'subscriptions';

export interface CrateOdds {
  crateId: string;
  rarities: { rarity: Rarity; probability: number; vehicles: number }[];
  /** Per-vehicle probabilities, published in full. */
  items: { vehicleId: string; rarity: Rarity; probability: number }[];
  pity: { minRarity: Rarity; after: number } | null;
}

export interface PityStatus {
  minRarity: Rarity;
  after: number;
  openedSince: number;
}

export interface CrateInfo {
  id: string;
  name: string;
  description: string;
  priceVc: number;
  availableUntil: number | null;
  odds: CrateOdds;
}

export interface Cosmetic {
  id: string;
  kind: 'scanner_skin' | 'garage_environment' | 'frame' | 'title';
  name: string;
  /** VC price in the shop, or null when it is not sold. */
  priceVc: number | null;
  /** Included with VYNR Black while active; never sold for VC as well. */
  black: boolean;
  season: string | null;
}

export interface SeasonTier {
  tier: number;
  xp: number;
  free: { vc?: number; cosmetic?: string } | null;
  /** Premium (VYNR Black) rewards are cosmetic only. */
  premium: { cosmetic: string } | null;
}

export interface SeasonInfo {
  id: string;
  name: string;
  theme: Record<string, unknown>;
  startsAt: number;
  endsAt: number;
  tiers: SeasonTier[];
}

export interface AchievementInfo {
  id: string;
  name: string;
  description: string;
  rewardVc: number;
  track: 'discovery' | 'ownership';
}

export interface AchievementStatus extends AchievementInfo {
  claimed: boolean;
  complete: boolean;
}

export interface EconomyConfig {
  features: ServerFeature[];
  catalogVersion: string;
  crates: CrateInfo[];
  showroomVc: Record<Rarity, number>;
  scrapVc: Record<Rarity, number>;
  discoveryVc: Record<Rarity, number>;
  market: { feeRate: number; priceBounds: Record<Rarity, { min: number; max: number }>; tradeHoldMs: number };
  cosmetics: Cosmetic[];
  seasons: SeasonInfo[];
  achievements: AchievementInfo[];
  black: { benefits: string[]; products: Record<string, { id: string; provisionalPriceUsd: number; period: string }>; available: boolean };
}

export interface Collectible {
  id: string;
  vehicleId: string;
  serial: number;
  colour: string;
  edition: string;
  origin: 'discovered' | 'unboxed' | 'showroom';
  acquiredAt: number;
  createdAt: number;
}

export interface Me {
  balance: number;
  stats: {
    discoveries: number;
    distinctVehicles: number;
    distinctMakes: number;
    distinctCountries: number;
    xp: number;
    owned: number;
    ownedDistinctVehicles: number;
    ownedDistinctMakes: number;
    catalogSize: number;
  };
  black: boolean;
  trade: { eligible: boolean; reason: string | null };
  cosmetics: string[];
}

export interface LedgerEntry {
  id: number;
  delta: number;
  balanceAfter: number;
  reason: string;
  ref: string | null;
  createdAt: number;
}

export interface DiscoveryClaim {
  discoveryId: string;
  vehicleId: string;
  first: boolean;
  rewardVc: number;
  xp: number;
  balance: number;
  collectible: Collectible | null;
  /** This account's nth verified discovery (1-based). */
  number?: number;
  /** The server returned the stored receipt of an earlier, identical claim (a retry). */
  replayed?: boolean;
}

export interface CrateOpening {
  openingId: string;
  crateId: string;
  collectible: Collectible;
  rarity: Rarity;
  pityApplied: boolean;
  duplicate: boolean;
  balance: number;
}

export interface UnseenOpening {
  openingId: string;
  crateId: string;
  rarity: Rarity;
  pityApplied: number | boolean;
  createdAt: number;
  vehicleId: string;
  collectibleId: string;
}

export interface Listing {
  id: string;
  collectibleId: string;
  vehicleId: string;
  rarity: Rarity;
  price: number;
  status: 'active' | 'sold' | 'cancelled';
  /** Public handle of the seller, or null for a private collector. */
  seller: string | null;
  createdAt: number;
  serial: number;
  colour: string;
  edition?: string;
  origin: Collectible['origin'];
}

export interface Provenance {
  collectible: Collectible & { burned: boolean };
  /** Owners appear by public handle only, otherwise null ("Private collector"). */
  history: { kind: string; price: number | null; at: number; toHandle: string | null }[];
}

export interface SeasonProgress {
  season: SeasonInfo;
  xp: number;
  claims: { tier: number; track: 'free' | 'premium' }[];
}

export interface Entitlements {
  black: boolean;
  subscriptions: { platform: 'apple' | 'google'; environment: string; productId: string; state: string; expiresAt: number | null }[];
}

export interface ProfileSettings {
  handle: string | null;
  public: boolean;
  environment?: string;
  scannerSkin?: string;
  frame?: string;
  title?: string;
  showcase?: string[];
}

export interface PublicProfile {
  handle: string;
  environment: string;
  frame: string | null;
  title: string | null;
  showcase: (Collectible & { burned: boolean })[];
  stats: { distinctVehicles: number; distinctMakes: number; owned: number; xp: number };
  wishlist: string[];
}
