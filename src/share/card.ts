import type { Catalog } from '@/catalog';
import type { EncounterRecord, Rarity } from '@/domain/types';

export type CardFormat = 'portrait' | 'square';

/** Pixel sizes of the exported image: 9:16 for Stories, Reels and TikTok; 1:1 for feeds and messaging. */
export const CARD_SIZES: Record<CardFormat, { width: number; height: number }> = {
  portrait: { width: 1080, height: 1920 },
  square: { width: 1080, height: 1080 },
};

/**
 * Everything a share card may show, and nothing else. Built from an allowlist
 * so a card can never carry a location, a timestamp precise enough to place
 * someone, a plate, a face, an account id, a token or the player's settings.
 * A photo is included only when the player asks for it and the photo was
 * pixelated on the phone before it was saved (VYNR keeps no other photos).
 */
export interface ShareCardModel {
  make: string;
  model: string;
  generation: string;
  years: string;
  rarity: Rarity;
  /** "Discovery #12": the player's nth distinct vehicle, or the server's verified number when known. */
  discoveryNumber: number;
  xp: number;
  /** VC from a server-verified discovery; null when unverified. */
  vc: number | null;
  verified: boolean;
  firstDiscovery: boolean;
  /** The player's chosen collector name. Never an account id or email. */
  collector: string;
  /** Month and year only. */
  spotted: string;
  /** A redacted local thumbnail, only when requested and allowed. */
  photoUri: string | null;
  simulated: boolean;
}

export interface ShareCardInput {
  encounter: EncounterRecord;
  /** All local encounters, to number this discovery. */
  encounters: readonly EncounterRecord[];
  catalog: Catalog;
  collector: string;
  includePhoto: boolean;
  verified?: { vc: number; number?: number } | null;
}

const COLLECTOR = /^[A-Za-z0-9_\-. ]{3,20}$/;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Returns null for encounters that cannot be shared (field notes without a catalog vehicle). */
export function buildShareCard(input: ShareCardInput): ShareCardModel | null {
  const { encounter, catalog } = input;
  const vehicle = encounter.vehicleId ? catalog.getVehicle(encounter.vehicleId) : undefined;
  if (!vehicle) return null;
  const maker = catalog.getManufacturer(vehicle.manufacturerId);
  // Distinct catalog vehicles discovered up to and including this one.
  const firsts = input.encounters
    .filter((e) => e.vehicleId && e.isFirstDiscovery && e.createdAt <= encounter.createdAt)
    .map((e) => e.vehicleId);
  const localNumber = Math.max(1, new Set(firsts).size);
  const d = new Date(encounter.createdAt);
  const photoAllowed = input.includePhoto && !!encounter.photoUri && encounter.source !== 'simulated';
  return {
    make: maker?.name ?? vehicle.manufacturerId,
    model: vehicle.model,
    generation: vehicle.generation,
    years: `${vehicle.yearStart}–${vehicle.yearEnd ?? 'present'}`,
    rarity: vehicle.rarity,
    discoveryNumber: input.verified?.number ?? localNumber,
    xp: encounter.xpAwarded,
    vc: input.verified ? input.verified.vc : null,
    verified: !!input.verified,
    firstDiscovery: encounter.isFirstDiscovery,
    collector: COLLECTOR.test(input.collector.trim()) ? input.collector.trim() : 'VYNR collector',
    spotted: `${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`,
    photoUri: photoAllowed ? encounter.photoUri : null,
    simulated: encounter.source === 'simulated',
  };
}

/** Plain-text message that accompanies the image (no links that identify the player). */
export function shareMessage(card: ShareCardModel): string {
  const what = `${card.make} ${card.model} (${card.generation})`;
  return card.firstDiscovery ? `New ${card.rarity} discovery on VYNR: ${what}. Discovery #${card.discoveryNumber}.` : `Spotted on VYNR: ${what}.`;
}
