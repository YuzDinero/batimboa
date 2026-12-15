import type { PlanId } from '../database/schema.js';

export type Interval = 'month' | 'half' | 'year';
export const INTERVALS = ['month', 'half', 'year'] as const;
/** Months covered by one payment. */
export const MONTHS: Record<Interval, number> = { month: 1, half: 6, year: 12 };

export interface PlanDef {
  id: PlanId;
  name: string;
  tagline: string;
  /** Regular monthly price, shown struck through. Euro cents. */
  listMonthCents: number;
  /**
   * What the customer pays per period, in euro cents. Stripe holds the real prices; these must match them
   * (see scripts/stripe-setup.mjs). Launch offer: about -25 % monthly, about -30 % for 6 months, about -40 % for a year.
   */
  prices: Record<Interval, number>;
  chefLimit: number;
  features: string[];
}

export const PLANS: readonly PlanDef[] = [
  {
    id: 'ess', name: 'Essentiel', tagline: 'Pour suivre un chantier simple', listMonthCents: 1999,
    prices: { month: 1499, half: 8399, year: 14399 }, chefLimit: 1,
    features: ['Ton chef de chantier inclus, sans frais pour lui', 'Preuves photo vérifiées et défis', 'Alertes de retard et signalements', 'Mode discret'],
  },
  {
    id: 'ser', name: 'Sérénité', tagline: 'Recommandée', listMonthCents: 3999,
    prices: { month: 3199, half: 16799, year: 28799 }, chefLimit: 3,
    features: ['Tout Essentiel', "Jusqu'à 3 chefs de chantier inclus", '1 visite de vérification par trimestre', 'Aide prioritaire'],
  },
  {
    id: 'pre', name: 'Présence', tagline: 'Pour les gros chantiers', listMonthCents: 7999,
    prices: { month: 6399, half: 33599, year: 57599 }, chefLimit: 3,
    features: ['Tout Sérénité', '1 visite de vérification par mois', 'Un appel chaque semaine avec un vérificateur Batimboa'],
  },
];

export const lookupKey = (plan: PlanId, interval: Interval) => `batimboa_${plan}_${interval}`;
export function parseLookupKey(key: string | null | undefined): { plan: PlanId; interval: Interval } | null {
  const m = /^batimboa_(ess|ser|pre)_(month|half|year)$/.exec(key ?? '');
  return m ? { plan: m[1] as PlanId, interval: m[2] as Interval } : null;
}

/**
 * Simulation: "paying" activates the plan at once, without Stripe. For demos and tests before
 * Stripe is set up. Refused in production.
 */
export const simulationOn = () => process.env.BILLING_SIMULATION === '1' && process.env.NODE_ENV !== 'production';

/** Stripe statuses that keep the service on. past_due keeps it on while Stripe retries the card. */
const LIVE = new Set(['active', 'trialing', 'past_due']);

/** The plan that applies now, or null when the project has none. */
export function effectivePlan(p: { plan: PlanId | null; subscriptionStatus: string | null }): PlanDef | null {
  if (process.env.BILLING_DEV_FREE === '1') return PLANS[2];
  if (!p.plan || !p.subscriptionStatus || !LIVE.has(p.subscriptionStatus)) return null;
  return PLANS.find((x) => x.id === p.plan) ?? null;
}

export const REFERRAL_CREDIT_CENTS = 500;
/** A referrer earns at most this many credits per calendar year; the referred person always gets theirs. */
export const REFERRER_YEARLY_CAP = 10;
