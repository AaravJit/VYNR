import type { Rarity } from './types';

/**
 * How a discovery reveal feels, by rarity. Original VYNR sounds only
 * (scripts/generate-sounds.py). Every reveal is skippable and collapses to a
 * static result when the system "reduce motion" setting is on.
 */
export interface RevealFeedback {
  sound: 'discovery' | 'discoveryRare';
  /** Haptic beats after the first success tap, in ms from the reveal start. */
  extraBeats: number[];
  /** Entrance duration; longer for rarer cars, never more than ~1.3 s in total. */
  revealMs: number;
  glowMs: number;
  /** Peak opacity of the rarity glow behind the card. */
  glowOpacity: number;
}

const TABLE: Record<Rarity, RevealFeedback> = {
  common: { sound: 'discovery', extraBeats: [], revealMs: 420, glowMs: 500, glowOpacity: 0.06 },
  uncommon: { sound: 'discovery', extraBeats: [], revealMs: 480, glowMs: 600, glowOpacity: 0.08 },
  rare: { sound: 'discoveryRare', extraBeats: [260], revealMs: 520, glowMs: 700, glowOpacity: 0.1 },
  exotic: { sound: 'discoveryRare', extraBeats: [240, 420], revealMs: 560, glowMs: 760, glowOpacity: 0.13 },
  legendary: { sound: 'discoveryRare', extraBeats: [220, 400, 580], revealMs: 600, glowMs: 700, glowOpacity: 0.16 },
};

export function revealFeedback(rarity: Rarity | null | undefined, firstDiscovery: boolean): RevealFeedback {
  const base = TABLE[rarity ?? 'common'];
  // Repeat sightings get a single quiet tap: the big moment is for new cars.
  return firstDiscovery ? base : { ...base, sound: 'discovery', extraBeats: [], glowOpacity: base.glowOpacity / 2 };
}
