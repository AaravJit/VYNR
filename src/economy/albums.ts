import type { Catalog } from '@/catalog';

import type { Collectible } from './types';

export interface Album {
  manufacturerId: string;
  name: string;
  /** Distinct catalog generations of this make the player owns. */
  owned: number;
  total: number;
  items: Collectible[];
}

/**
 * Groups owned collectibles into one album per manufacturer, with progress
 * toward owning every catalog generation of that make. Pure, so the same
 * numbers can be checked in tests against the server's inventory.
 */
export function buildAlbums(inventory: readonly Collectible[], catalog: Catalog): Album[] {
  const byMake = new Map<string, Collectible[]>();
  for (const c of inventory) {
    const v = catalog.getVehicle(c.vehicleId);
    if (!v) continue;
    byMake.set(v.manufacturerId, [...(byMake.get(v.manufacturerId) ?? []), c]);
  }
  return [...byMake.entries()]
    .map(([manufacturerId, items]) => ({
      manufacturerId,
      name: catalog.getManufacturer(manufacturerId)?.name ?? manufacturerId,
      owned: new Set(items.map((i) => i.vehicleId)).size,
      total: catalog.vehiclesByManufacturer(manufacturerId).length,
      items: [...items].sort((a, b) => b.acquiredAt - a.acquiredAt),
    }))
    .sort((a, b) => b.owned / b.total - a.owned / a.total || a.name.localeCompare(b.name));
}
