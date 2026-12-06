import { buildAlbums } from '@/economy/albums';
import type { Collectible } from '@/economy/types';

import { smallCatalog } from '../helpers/fixtures';

const c = (id: string, vehicleId: string, acquiredAt = 1): Collectible => ({ id, vehicleId, serial: 1, colour: 'Red', edition: 'standard', origin: 'discovered', acquiredAt, createdAt: 1 });

describe('garage albums', () => {
  it('groups by manufacturer and counts distinct generations toward completion', () => {
    const albums = buildAlbums([c('1', 'a1'), c('2', 'a1', 5), c('3', 'a2'), c('4', 'b1'), c('5', 'unknown')], smallCatalog());
    expect(albums.map((a) => [a.name, a.owned, a.total, a.items.length])).toEqual([
      ['Beta', 1, 1, 1],
      ['Alpha', 2, 3, 3],
    ]);
    expect(albums[1]!.items[0]!.id).toBe('2');
  });
});
