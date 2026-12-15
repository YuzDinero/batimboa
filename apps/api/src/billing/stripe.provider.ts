import Stripe from 'stripe';

export const STRIPE = Symbol('STRIPE');
export type StripeClient = Stripe;

/** Null when STRIPE_SECRET_KEY is not set: billing routes then answer 503 instead of crashing. */
export const stripeProvider = {
  provide: STRIPE,
  useFactory: (): Stripe | null => (process.env.STRIPE_SECRET_KEY ? new Stripe(process.env.STRIPE_SECRET_KEY) : null),
};
