import type { EncounterRecord } from '@/domain/types';
import { revealFeedback } from '@/domain/feedback';
import { buildShareCard, CARD_SIZES, shareMessage } from '@/share/card';

import { smallCatalog, T0 } from '../helpers/fixtures';

const catalog = smallCatalog();
const enc = (id: string, vehicleId: string | null, extra: Partial<EncounterRecord> = {}): EncounterRecord => ({
  id,
  vehicleId,
  label: vehicleId ? null : 'Unknown sedan',
  source: 'ai_confirmed',
  confidence: 0.9,
  provider: 'remote',
  xpAwarded: 250,
  encounterIndex: 0,
  isFirstDiscovery: true,
  photoUri: 'file:///thumbs/redacted.jpg',
  intel: null,
  createdAt: T0,
  ...extra,
});

describe('share cards', () => {
  const all = [enc('e1', 'a1', { createdAt: T0 - 1000 }), enc('e2', 'b1'), enc('e3', 'a1', { isFirstDiscovery: false, createdAt: T0 + 5 })];

  it('shows only allowlisted fields and numbers the discovery', () => {
    const card = buildShareCard({ encounter: all[1]!, encounters: all, catalog, collector: 'Spotter-AB12', includePhoto: false })!;
    expect(card).toMatchObject({ make: 'Beta', model: 'Cruiser', generation: 'C1', rarity: 'rare', discoveryNumber: 2, xp: 250, verified: false, vc: null });
    expect(card.photoUri).toBeNull();
    expect(card.spotted).toBe('Nov 2026');
    expect(Object.keys(card).sort()).toEqual(
      ['collector', 'discoveryNumber', 'firstDiscovery', 'generation', 'make', 'model', 'photoUri', 'rarity', 'simulated', 'spotted', 'verified', 'vc', 'xp', 'years'].sort(),
    );
    expect(JSON.stringify(card)).not.toMatch(/T12:|latitude|longitude|plate/i);
  });

  it('includes the photo only on request, never for simulated scans, and prefers the server number', () => {
    const withPhoto = buildShareCard({ encounter: all[1]!, encounters: all, catalog, collector: 'Spotter', includePhoto: true, verified: { vc: 90, number: 7 } })!;
    expect(withPhoto.photoUri).toBe('file:///thumbs/redacted.jpg');
    expect(withPhoto.discoveryNumber).toBe(7);
    expect(withPhoto.vc).toBe(90);
    const sim = buildShareCard({ encounter: enc('s', 'a1', { source: 'simulated' }), encounters: all, catalog, collector: 'Spotter', includePhoto: true })!;
    expect(sim.photoUri).toBeNull();
    expect(sim.simulated).toBe(true);
  });

  it('never shows an unsafe collector name and refuses field notes', () => {
    const card = buildShareCard({ encounter: all[0]!, encounters: all, catalog, collector: 'me@example.com', includePhoto: false })!;
    expect(card.collector).toBe('VYNR collector');
    expect(buildShareCard({ encounter: enc('f', null), encounters: all, catalog, collector: 'x', includePhoto: false })).toBeNull();
    expect(shareMessage(card)).toMatch(/Discovery #1/);
  });

  it('exports Story and square sizes', () => {
    expect(CARD_SIZES.portrait.height / CARD_SIZES.portrait.width).toBeCloseTo(16 / 9);
    expect(CARD_SIZES.square.width).toBe(CARD_SIZES.square.height);
  });
});

describe('rarity reveal feedback', () => {
  it('escalates with rarity and stays quiet for repeats', () => {
    expect(revealFeedback('common', true).extraBeats).toHaveLength(0);
    expect(revealFeedback('legendary', true).extraBeats.length).toBeGreaterThan(revealFeedback('rare', true).extraBeats.length);
    expect(revealFeedback('legendary', true).sound).toBe('discoveryRare');
    expect(revealFeedback('legendary', false)).toMatchObject({ sound: 'discovery', extraBeats: [] });
    expect(revealFeedback(null, true).sound).toBe('discovery');
  });
});
