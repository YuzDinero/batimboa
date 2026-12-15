import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import Stripe from 'stripe';
import request from 'supertest';
import { execSync } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { STRIPE } from '../src/billing/stripe.provider.js';

const DB = process.env.TEST_DATABASE_URL ?? 'postgres://postgres@127.0.0.1:5432/batimboa_test';
process.env.DATABASE_URL = DB;
process.env.COOKIE_INSECURE = '1';
process.env.STRIPE_WEBHOOK_SECRET = 'whsec_test_batimboa';
delete process.env.BILLING_DEV_FREE;

const password = 'un-mot-de-passe-long';
const real = new Stripe('sk_test_offline');
let app: INestApplication;
let n = 0;

/** Records every call; returns what Stripe would. No network. */
const calls: Array<{ fn: string; args: unknown[] }> = [];
const subs = new Map<string, unknown>();
const fake = {
  webhooks: real.webhooks,
  prices: { list: async (p: { lookup_keys: string[] }) => ({ data: [{ id: `price_${p.lookup_keys[0]}` }] }) },
  customers: {
    create: async (...args: unknown[]) => { calls.push({ fn: 'customers.create', args }); return { id: `cus_${++n}` }; },
    createBalanceTransaction: async (...args: unknown[]) => { calls.push({ fn: 'balance', args }); return { id: `cbtxn_${++n}` }; },
  },
  checkout: { sessions: { create: async (...args: unknown[]) => { calls.push({ fn: 'checkout', args }); return { url: 'https://checkout.stripe.test/s' }; } } },
  billingPortal: { sessions: { create: async () => ({ url: 'https://billing.stripe.test/p' }) } },
  subscriptions: { retrieve: async (id: string) => subs.get(id) },
};

function sendEvent(id: string, type: string, object: unknown, secret = process.env.STRIPE_WEBHOOK_SECRET!) {
  const payload = JSON.stringify({ id, object: 'event', type, data: { object } });
  const header = real.webhooks.generateTestHeaderString({ payload, secret });
  return request(app.getHttpServer()).post('/api/billing/webhook').set('stripe-signature', header).set('content-type', 'application/json').send(payload);
}

function subscription(id: string, customer: string, projectId: string, status: string, key = 'batimboa_ess_month') {
  const s = { id, object: 'subscription', customer, status, metadata: { projectId }, cancel_at_period_end: false, cancel_at: null, items: { data: [{ price: { id: 'p', lookup_key: key }, current_period_end: Math.floor(Date.now() / 1000) + 30 * 86400 }] } };
  subs.set(id, s);
  return s;
}

async function account(name: string) {
  const agent = request.agent(app.getHttpServer());
  await agent.post('/api/auth/sign-up').send({ email: `${name.toLowerCase()}-${Date.now()}-${Math.random().toString(36).slice(2)}@example.test`, password, displayName: name }).expect(201);
  return agent;
}

beforeAll(async () => {
  execSync(`psql "${DB}" -q -c "drop schema public cascade; create schema public; drop schema if exists drizzle cascade;"`);
  execSync('npx drizzle-kit migrate', { env: { ...process.env, DATABASE_URL: DB }, stdio: 'ignore' });
  const { AppModule } = await import('../src/app.module.js');
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).overrideProvider(STRIPE).useValue(fake).compile();
  app = moduleRef.createNestApplication({ rawBody: true });
  app.setGlobalPrefix('api');
  await app.init();
});

afterAll(async () => {
  await app?.close();
});

describe('billing and referral', () => {
  it('a project needs a plan before a chef joins, and the plan limits chefs', async () => {
    const owner = await account('Proprio');
    const chef1 = await account('Paul');
    const chef2 = await account('Jean');
    const stranger = await account('Inconnu');
    const { id: pid } = (await owner.post('/api/projects').send({ name: 'M', city: 'douala', surfaceM2: 100, finish: 'std' }).expect(201)).body;

    expect((await owner.get(`/api/projects/${pid}/billing`).expect(200)).body).toMatchObject({ plan: null, chefLimit: 0, paymentsEnabled: true });
    await owner.post(`/api/projects/${pid}/invites`).expect(402);
    await stranger.post(`/api/projects/${pid}/billing/checkout`).send({ plan: 'ess', interval: 'month' }).expect(404);
    await owner.post(`/api/projects/${pid}/billing/checkout`).send({ plan: 'gold', interval: 'month' }).expect(400);

    const { url } = (await owner.post(`/api/projects/${pid}/billing/checkout`).send({ plan: 'ess', interval: 'month' }).expect(201)).body;
    expect(url).toBe('https://checkout.stripe.test/s');
    const session = calls.find((c) => c.fn === 'checkout')!.args[0] as { customer: string; subscription_data: { metadata: { projectId: string } } };
    expect(session.subscription_data.metadata.projectId).toBe(pid);
    const customer = session.customer;

    // Forged or unsigned webhooks are refused.
    const sub = subscription('sub_1', customer, pid, 'active');
    await sendEvent('evt_bad', 'customer.subscription.created', sub, 'whsec_wrong').expect(400);
    await request(app.getHttpServer()).post('/api/billing/webhook').send({ id: 'evt_x' }).expect(400);

    // A subscription for someone else's project is ignored.
    const { id: otherPid } = (await stranger.post('/api/projects').send({ name: 'X', city: 'douala', surfaceM2: 80, finish: 'eco' }).expect(201)).body;
    subscription('sub_evil', customer, otherPid, 'active');
    await sendEvent('evt_evil', 'customer.subscription.created', { id: 'sub_evil' }).expect(200);
    expect((await stranger.get(`/api/projects/${otherPid}/billing`)).body.plan).toBeNull();

    await sendEvent('evt_1', 'customer.subscription.created', sub).expect(200);
    expect((await owner.get(`/api/projects/${pid}/billing`)).body).toMatchObject({ plan: 'ess', interval: 'month', status: 'active', chefLimit: 1 });
    await owner.post(`/api/projects/${pid}/billing/checkout`).send({ plan: 'ser', interval: 'month' }).expect(409);

    // Essentiel: one chef.
    const { code } = (await owner.post(`/api/projects/${pid}/invites`).expect(201)).body;
    await chef1.post('/api/join').send({ code }).expect(201);
    await owner.post(`/api/projects/${pid}/invites`).expect(409);

    // Upgrade to Sérénité through the portal: Stripe sends an update.
    subscription('sub_1', customer, pid, 'active', 'batimboa_ser_year');
    await sendEvent('evt_2', 'customer.subscription.updated', { id: 'sub_1' }).expect(200);
    expect((await owner.get(`/api/projects/${pid}/billing`)).body).toMatchObject({ plan: 'ser', interval: 'year', chefLimit: 3 });
    const second = (await owner.post(`/api/projects/${pid}/invites`).expect(201)).body.code;
    await chef2.post('/api/join').send({ code: second }).expect(201);

    // Cancelled: the plan is gone, no new chef can join.
    subscription('sub_1', customer, pid, 'canceled', 'batimboa_ser_year');
    await sendEvent('evt_3', 'customer.subscription.deleted', { id: 'sub_1' }).expect(200);
    expect((await owner.get(`/api/projects/${pid}/billing`)).body.plan).toBeNull();
    await owner.post(`/api/projects/${pid}/invites`).expect(402);
    expect((await owner.post(`/api/projects/${pid}/billing/portal`).expect(201)).body.url).toBe('https://billing.stripe.test/p');
  });

  it('credits 5 € to both sides once, on the first paid invoice', async () => {
    const parrain = await account('Awa');
    const filleul = await account('Moussa');
    const { code } = (await parrain.get('/api/referral').expect(200)).body;
    expect(code).toMatch(/^AWA-[A-Z2-9]{4}$/);
    expect((await parrain.get('/api/referral')).body.code).toBe(code);

    await parrain.post('/api/referral').send({ code }).expect(400);
    await filleul.post('/api/referral').send({ code: 'NOPE-0000' }).expect(400);
    await filleul.post('/api/referral').send({ code: code.toLowerCase() }).expect(204);
    await filleul.post('/api/referral').send({ code }).expect(409);
    expect((await filleul.get('/api/referral')).body).toMatchObject({ hasReferrer: true, canApply: false });

    const { id: pid } = (await filleul.post('/api/projects').send({ name: 'M', city: 'yaounde', surfaceM2: 90, finish: 'std' }).expect(201)).body;
    const before = calls.length;
    await filleul.post(`/api/projects/${pid}/billing/checkout`).send({ plan: 'ess', interval: 'month' }).expect(201);
    const customer = (calls.slice(before).find((c) => c.fn === 'checkout')!.args[0] as { customer: string }).customer;

    const balancesBefore = calls.filter((c) => c.fn === 'balance').length;
    const invoice = { id: 'in_1', object: 'invoice', customer, billing_reason: 'subscription_create', amount_paid: 1999 };
    await sendEvent('evt_inv_1', 'invoice.paid', invoice).expect(200);
    await sendEvent('evt_inv_1', 'invoice.paid', invoice).expect(200); // redelivered
    await sendEvent('evt_inv_2', 'invoice.paid', { ...invoice, id: 'in_2', billing_reason: 'subscription_cycle' }).expect(200);
    const credits = calls.filter((c) => c.fn === 'balance').slice(balancesBefore);
    expect(credits).toHaveLength(2);
    for (const c of credits) expect(c.args[1]).toMatchObject({ amount: -500, currency: 'eur' });
    expect(credits[0].args[0]).toBe(customer);
    expect(credits[1].args[0]).not.toBe(customer);

    expect((await parrain.get('/api/referral')).body).toMatchObject({ rewards: 1, earnedCents: 500 });
    expect((await filleul.get('/api/referral')).body.earnedCents).toBe(500);
  });
});
