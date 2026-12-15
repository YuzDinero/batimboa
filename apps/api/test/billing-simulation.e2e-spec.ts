import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { execSync } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const DB = process.env.TEST_DATABASE_URL ?? 'postgres://postgres@127.0.0.1:5432/batimboa_test';
process.env.DATABASE_URL = DB;
process.env.COOKIE_INSECURE = '1';
process.env.BILLING_SIMULATION = '1';
delete process.env.STRIPE_SECRET_KEY;
delete process.env.BILLING_DEV_FREE;

let app: INestApplication;

beforeAll(async () => {
  execSync(`psql "${DB}" -q -c "drop schema public cascade; create schema public; drop schema if exists drizzle cascade;"`);
  execSync('npx drizzle-kit migrate', { env: { ...process.env, DATABASE_URL: DB }, stdio: 'ignore' });
  const { AppModule } = await import('../src/app.module.js');
  app = (await Test.createTestingModule({ imports: [AppModule] }).compile()).createNestApplication();
  app.setGlobalPrefix('api');
  await app.init();
});

afterAll(async () => {
  await app?.close();
});

describe('payment simulation (no Stripe)', () => {
  it('activates a plan at once, then stops it', async () => {
    const owner = request.agent(app.getHttpServer());
    await owner.post('/api/auth/sign-up').send({ email: `sim-${Date.now()}@example.test`, password: 'un-mot-de-passe-long', displayName: 'Sim' }).expect(201);
    const { id: pid } = (await owner.post('/api/projects').send({ name: 'M', city: 'douala', surfaceM2: 100, finish: 'std' }).expect(201)).body;

    expect((await owner.get(`/api/projects/${pid}/billing`)).body).toMatchObject({ plan: null, paymentsEnabled: true, simulation: true });
    await owner.post(`/api/projects/${pid}/invites`).expect(402);

    const { url } = (await owner.post(`/api/projects/${pid}/billing/checkout`).send({ plan: 'ser', interval: 'half' }).expect(201)).body;
    expect(url).toContain(`/chantiers/${pid}/abonnement?paye=1`);
    const b = (await owner.get(`/api/projects/${pid}/billing`)).body;
    expect(b).toMatchObject({ plan: 'ser', interval: 'half', status: 'active', chefLimit: 3, simulated: true });
    const months = (new Date(b.currentPeriodEnd).getTime() - Date.now()) / (30.4 * 86400_000);
    expect(Math.round(months)).toBe(6);
    await owner.post(`/api/projects/${pid}/invites`).expect(201);

    await owner.post(`/api/projects/${pid}/billing/simulation/stop`).expect(204);
    await owner.post(`/api/projects/${pid}/billing/simulation/stop`).expect(409);
    expect((await owner.get(`/api/projects/${pid}/billing`)).body.plan).toBeNull();

    const plans = (await request(app.getHttpServer()).get('/api/plans').expect(200)).body;
    expect(plans[0]).toMatchObject({ id: 'ess', listMonthCents: 1999, prices: { month: 1499, half: 8399, year: 14399 } });
  });
});
