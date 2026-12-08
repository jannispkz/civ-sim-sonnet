/** Food goods are measured in rations: one ration feeds one adult for one day (about 2000 kcal). */
export const G = {
  Plants: 0,
  Meat: 1,
  Fish: 2,
  Grain: 3,
  Dairy: 4,
  Dried: 5,
  Wood: 6,
  Stone: 7,
  Flint: 8,
  Clay: 9,
  Fiber: 10,
  Hide: 11,
  Herbs: 12,
  Tools: 13,
  MetalTools: 14,
  Clothing: 15,
  Pottery: 16,
  Copper: 17,
  Tin: 18,
  IronOre: 19,
  Metal: 20,
  Coal: 21,
  Gold: 22,
  Salt: 23,
  Ornaments: 24,
} as const;

export type Good = (typeof G)[keyof typeof G];

export interface GoodInfo {
  name: string;
  food: boolean;
  /** Fraction lost per day in ordinary storage. */
  spoil: number;
  /** Relative trade value per unit. */
  value: number;
}

export const GOODS: GoodInfo[] = [
  { name: 'Fresh plants', food: true, spoil: 0.07, value: 1 },
  { name: 'Meat', food: true, spoil: 0.18, value: 1.4 },
  { name: 'Fish', food: true, spoil: 0.2, value: 1.2 },
  { name: 'Grain', food: true, spoil: 0.0025, value: 1 },
  { name: 'Milk and cheese', food: true, spoil: 0.1, value: 1.1 },
  { name: 'Dried food', food: true, spoil: 0.004, value: 1.5 },
  { name: 'Wood', food: false, spoil: 0.0005, value: 0.3 },
  { name: 'Stone', food: false, spoil: 0, value: 0.3 },
  { name: 'Flint', food: false, spoil: 0, value: 1.5 },
  { name: 'Clay', food: false, spoil: 0, value: 0.3 },
  { name: 'Fibre', food: false, spoil: 0.002, value: 0.5 },
  { name: 'Hides', food: false, spoil: 0.004, value: 1.5 },
  { name: 'Healing herbs', food: false, spoil: 0.01, value: 2 },
  { name: 'Stone tools', food: false, spoil: 0.002, value: 3 },
  { name: 'Metal tools', food: false, spoil: 0.0008, value: 12 },
  { name: 'Clothing', food: false, spoil: 0.0015, value: 5 },
  { name: 'Pottery', food: false, spoil: 0.001, value: 2.5 },
  { name: 'Copper ore', food: false, spoil: 0, value: 4 },
  { name: 'Tin ore', food: false, spoil: 0, value: 8 },
  { name: 'Iron ore', food: false, spoil: 0, value: 2 },
  { name: 'Metal ingots', food: false, spoil: 0, value: 9 },
  { name: 'Coal', food: false, spoil: 0, value: 1 },
  { name: 'Gold', food: false, spoil: 0, value: 40 },
  { name: 'Salt', food: false, spoil: 0.0005, value: 4 },
  { name: 'Ornaments', food: false, spoil: 0.0005, value: 8 },
];

export const N_GOODS = GOODS.length;

/** Foods in the order a household eats them: most perishable first. */
export const EAT_ORDER: Good[] = [G.Fish, G.Meat, G.Dairy, G.Plants, G.Dried, G.Grain];

export function foodTotal(stores: Float32Array): number {
  return stores[G.Plants] + stores[G.Meat] + stores[G.Fish] + stores[G.Grain] + stores[G.Dairy] + stores[G.Dried];
}

/** Remove up to `amount` rations from the stores and return what was taken. */
export function takeFood(stores: Float32Array, amount: number): number {
  let left = amount;
  for (const g of EAT_ORDER) {
    if (left <= 0) break;
    const n = Math.min(stores[g], left);
    stores[g] -= n;
    left -= n;
  }
  return amount - left;
}
