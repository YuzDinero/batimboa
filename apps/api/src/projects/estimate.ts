import type { City, Finish } from '../database/schema.js';

/** FCFA per euro (fixed parity). */
export const FCFA_PER_EUR = 655.957;

/** Published 2026 averages, FCFA per m², Yaoundé as reference. */
const PER_M2: Record<Finish, [number, number]> = {
  eco: [80_000, 120_000],
  std: [120_000, 180_000],
  moy: [180_000, 280_000],
};

/** Douala +15–20 %, Bafoussam −10–15 %, other places taken as Yaoundé. */
const CITY_FACTOR: Record<City, number> = { douala: 1.175, yaounde: 1, bafoussam: 0.875, autre: 1 };

/** Share of the total per step, in percent (labour spread across steps). Sums to 100. */
export const STEP_TEMPLATE: ReadonlyArray<{ name: string; share: number }> = [
  { name: 'Plans et permis', share: 4 },
  { name: 'Fondations', share: 14 },
  { name: 'Murs, chaînages et dalle', share: 26 },
  { name: 'Toiture', share: 14 },
  { name: 'Portes et fenêtres', share: 10 },
  { name: 'Électricité et plomberie', share: 10 },
  { name: 'Finitions', share: 22 },
];

export interface Estimate {
  lowFcfa: number;
  highFcfa: number;
  lowEurCents: number;
  highEurCents: number;
  steps: Array<{ name: string; share: number; lowEurCents: number; highEurCents: number }>;
}

const toEurCents = (fcfa: number) => Math.round((fcfa / FCFA_PER_EUR) * 100);

export function estimate(surfaceM2: number, city: City, finish: Finish): Estimate {
  const k = CITY_FACTOR[city];
  const [lo, hi] = PER_M2[finish];
  const lowFcfa = Math.round(surfaceM2 * lo * k);
  const highFcfa = Math.round(surfaceM2 * hi * k);
  return {
    lowFcfa,
    highFcfa,
    lowEurCents: toEurCents(lowFcfa),
    highEurCents: toEurCents(highFcfa),
    steps: STEP_TEMPLATE.map(({ name, share }) => ({
      name,
      share,
      lowEurCents: toEurCents((lowFcfa * share) / 100),
      highEurCents: toEurCents((highFcfa * share) / 100),
    })),
  };
}
