// Creates (once) the Batimboa products, prices and customer-portal settings in Stripe.
// Usage: STRIPE_SECRET_KEY=sk_test_... node scripts/stripe-setup.mjs
// Safe to run again: existing prices are found by their lookup key and kept.
import Stripe from 'stripe';

const stripe = new Stripe(process.env.STRIPE_SECRET_KEY ?? '');
// Launch prices. Keep in sync with src/billing/plans.ts.
const PLANS = [
  { id: 'ess', name: 'Batimboa Essentiel', month: 1499, half: 8399, year: 14399 },
  { id: 'ser', name: 'Batimboa Sérénité', month: 3199, half: 16799, year: 28799 },
  { id: 'pre', name: 'Batimboa Présence', month: 6399, half: 33599, year: 57599 },
];
const RECURRING = { month: { interval: 'month' }, half: { interval: 'month', interval_count: 6 }, year: { interval: 'year' } };
const INTERVALS = Object.keys(RECURRING);

const portalProducts = [];
for (const plan of PLANS) {
  const keys = INTERVALS.map((i) => `batimboa_${plan.id}_${i}`);
  const existing = await stripe.prices.list({ lookup_keys: keys, active: true, expand: ['data.product'] });
  let productId = existing.data[0]?.product?.id;
  if (!productId) {
    productId = (await stripe.products.create({ name: plan.name, metadata: { plan: plan.id } })).id;
  }
  const prices = [];
  for (const interval of INTERVALS) {
    const key = `batimboa_${plan.id}_${interval}`;
    let price = existing.data.find((p) => p.lookup_key === key);
    if (!price) {
      price = await stripe.prices.create({
        product: productId, currency: 'eur', unit_amount: plan[interval], recurring: RECURRING[interval],
        lookup_key: key, tax_behavior: 'inclusive',
      });
      console.log(`created ${key} ${price.id}`);
    } else {
      console.log(`kept    ${key} ${price.id}`);
    }
    prices.push(price.id);
  }
  portalProducts.push({ product: productId, prices });
}

const portal = await stripe.billingPortal.configurations.create({
  business_profile: { headline: 'Batimboa : gère ton abonnement' },
  features: {
    invoice_history: { enabled: true },
    payment_method_update: { enabled: true },
    subscription_cancel: { enabled: true, mode: 'at_period_end' },
    subscription_update: { enabled: true, default_allowed_updates: ['price'], products: portalProducts, proration_behavior: 'create_prorations' },
  },
});
console.log(`\nPortal configuration: ${portal.id}\nSet STRIPE_PORTAL_CONFIGURATION=${portal.id} in the API environment.`);
