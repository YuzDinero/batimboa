import type { PlanId } from '../database/schema.js';

export interface PlanDef {
  id: PlanId;
  name: string;
  tagline: string;
  /** Prices in euro cents. Stripe holds the real prices; these must match them (see scripts/stripe-setup.mjs). */
  monthCents: number;
  yearCents: number;
  chefLimit: number;
  features: string[];
}

export const PLANS: readonly PlanDef[] = [
  {
    id: 'ess', name: 'Essentiel', tagline: 'Pour suivre un chantier simple', monthCents: 1999, yearCents: 19999, chefLimit: 1,
    features: ['Ton chef de chantier inclus, sans frais pour lui', 'Preuves photo vérifiées et défis', 'Alertes de retard et signalements', 'Mode discret'],
  },
  {
    id: 'ser', name: 'Sérénité', tagline: 'Recommandée', monthCents: 3999, yearCents: 39999, chefLimit: 3,
    features: ['Tout Essentiel', "Jusqu'à 3 chefs de chantier inclus", '1 visite de vérification par trimestre', 'Aide prioritaire'],
  },
  {
    id: 'pre', name: 'Présence', tagline: 'Pour les gros chantiers', monthCents: 7999, yearCents: 79999, chefLimit: 3,
    features: ['Tout Sérénité', '1 visite de vérification par mois', 'Un appel chaque semaine avec un vérificateur Batimboa'],
  },
];

export type Interval = 'month' | 'year';
export const lookupKey = (plan: PlanId, interval: Interval) => `batimboa_${plan}_${interval}`;
export function parseLookupKey(key: string | null | undefined): { plan: PlanId; interval: Interval } | null {
  const m = /^batimboa_(ess|ser|pre)_(month|year)$/.exec(key ?? '');
  return m ? { plan: m[1] as PlanId, interval: m[2] as Interval } : null;
}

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
