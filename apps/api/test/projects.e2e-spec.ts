import { execSync } from 'node:child_process';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { fakeJpeg, jwk, metaFor } from './proof-helper.js';

const DB = process.env.TEST_DATABASE_URL ?? 'postgres://postgres@127.0.0.1:5432/batimboa_test';
process.env.DATABASE_URL = DB;
process.env.COOKIE_INSECURE = '1';
process.env.BILLING_DEV_FREE = '1';
process.env.STORAGE_DIR = './storage-test-projects';

let app: INestApplication;
const password = 'un-mot-de-passe-long';

async function account(name: string) {
  const agent = request.agent(app.getHttpServer());
  const email = `${name.normalize("NFD").replace(/[^a-z]/gi, "").toLowerCase()}-${Date.now()}-${Math.random().toString(36).slice(2)}@example.test`;
  await agent.post('/api/auth/sign-up').send({ email, password, displayName: name }).expect(201);
  return agent;
}

beforeAll(async () => {
  execSync(`psql "${DB}" -q -c "drop schema public cascade; create schema public; drop schema if exists drizzle cascade;"`);
  execSync('npx drizzle-kit migrate', { env: { ...process.env, DATABASE_URL: DB }, stdio: 'ignore' });
  const { AppModule } = await import('../src/app.module.js');
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = moduleRef.createNestApplication();
  app.setGlobalPrefix('api');
  await app.init();
});

afterAll(async () => {
  await app?.close();
  (await import('node:fs')).rmSync('./storage-test-projects', { recursive: true, force: true });
});

describe('authentication', () => {
  it('refuses project routes without a session', async () => {
    await request(app.getHttpServer()).get('/api/projects').expect(401);
  });

  it('signs up, reads /me, signs out', async () => {
    const owner = await account('Yuz');
    const me = await owner.get('/api/me').expect(200);
    expect(me.body.displayName).toBe('Yuz');
    expect(me.body.passwordHash).toBeUndefined();
    await owner.post('/api/auth/sign-out').expect(204);
    await owner.get('/api/me').expect(401);
  });

  it('rejects short passwords and duplicate emails', async () => {
    const email = `dup-${Date.now()}@example.test`;
    await request(app.getHttpServer()).post('/api/auth/sign-up').send({ email, password: 'court', displayName: 'A' }).expect(400);
    await request(app.getHttpServer()).post('/api/auth/sign-up').send({ email, password, displayName: 'A' }).expect(201);
    await request(app.getHttpServer()).post('/api/auth/sign-up').send({ email, password, displayName: 'B' }).expect(409);
  });

  it('signs in with the right password only', async () => {
    const email = `login-${Date.now()}@example.test`;
    await request(app.getHttpServer()).post('/api/auth/sign-up').send({ email, password, displayName: 'L' }).expect(201);
    await request(app.getHttpServer()).post('/api/auth/sign-in').send({ email, password: 'faux-mot-de-passe' }).expect(401);
    await request(app.getHttpServer()).post('/api/auth/sign-in').send({ email, password }).expect(200);
  });
});

describe('estimate', () => {
  it('is public', async () => {
    const res = await request(app.getHttpServer()).get('/api/estimate?surface=120&city=yaounde&finish=std').expect(200);
    expect(res.body.lowFcfa).toBe(14_400_000);
    expect(res.body.steps).toHaveLength(7);
  });
});

describe('projects, invitations and steps', () => {
  it('runs the whole loop and keeps strangers out', async () => {
    const owner = await account('Proprio');
    const chef = await account('Paul');
    const stranger = await account('Inconnu');

    const created = await owner
      .post('/api/projects')
      .send({ name: 'Maison Yaoundé', city: 'yaounde', surfaceM2: 120, finish: 'std' })
      .expect(201);
    const pid = created.body.id;
    expect(created.body.code).toMatch(/^[A-Z]\d{2}$/);

    const project = (await owner.get(`/api/projects/${pid}`).expect(200)).body;
    expect(project.role).toBe('owner');
    expect(project.steps).toHaveLength(7);
    const [first, second] = project.steps;

    // Strangers and the not-yet-invited chef see nothing (404, not 403).
    await stranger.get(`/api/projects/${pid}`).expect(404);
    await chef.get(`/api/projects/${pid}`).expect(404);
    await stranger.post(`/api/projects/${pid}/invites`).expect(404);

    // Invitation: single use.
    const { code } = (await owner.post(`/api/projects/${pid}/invites`).expect(201)).body;
    expect(code).toMatch(/^BAT-[A-Z]\d{2}-[A-Z2-9]{6}$/);
    await chef.post('/api/join').send({ code: code.toLowerCase() }).expect(201);
    await stranger.post('/api/join').send({ code }).expect(400);

    const chefView = (await chef.get(`/api/projects/${pid}`).expect(200)).body;
    expect(chefView.role).toBe('chef');
    expect(chefView.members.every((m: { role: string }) => m.role === 'chef')).toBe(true);

    // The chef cannot edit amounts or validate.
    await chef.patch(`/api/projects/${pid}/steps/${first.id}`).send({ amountCents: 1 }).expect(404);

    // Only the current step can be submitted, and only a submitted step validated.
    await chef.post(`/api/projects/${pid}/steps/${second.id}/submit`).expect(409);
    await owner.post(`/api/projects/${pid}/steps/${first.id}/validate`).expect(409);
    // A step can't be declared done without a photo from the site.
    await chef.post(`/api/projects/${pid}/steps/${first.id}/submit`).expect(409);
    const { deviceId } = (await chef.post('/api/devices').send({ publicKeyJwk: jwk }).expect(201)).body;
    const photo = fakeJpeg();
    await chef.post(`/api/projects/${pid}/proofs`).field('meta', JSON.stringify(metaFor(photo, first.id, deviceId))).attach('photo', photo, 'p.jpg').expect(201);
    await chef.post(`/api/projects/${pid}/steps/${first.id}/submit`).expect(204);
    await chef.post(`/api/projects/${pid}/steps/${first.id}/validate`).expect(404);
    await owner.post(`/api/projects/${pid}/steps/${first.id}/validate`).expect(204);
    await owner.post(`/api/projects/${pid}/steps/${first.id}/validate`).expect(409);

    const after = (await owner.get(`/api/projects/${pid}`).expect(200)).body;
    expect(after.steps[0].status).toBe('validated');
    expect(after.currentStepId).toBe(second.id);

    // Undo works while the next step has not moved.
    await owner.post(`/api/projects/${pid}/steps/${first.id}/reopen`).expect(204);
    await owner.post(`/api/projects/${pid}/steps/${first.id}/validate`).expect(204);

    // Validated steps are frozen.
    await owner.patch(`/api/projects/${pid}/steps/${first.id}`).send({ amountCents: 5 }).expect(409);
    await owner.patch(`/api/projects/${pid}/steps/${second.id}`).send({ amountCents: 450000, plannedFor: '2027-03' }).expect(204);

    // Removing the chef cuts access at once.
    const chefId = chefView.members[0].userId;
    await owner.delete(`/api/projects/${pid}/members/${chefId}`).expect(204);
    await chef.get(`/api/projects/${pid}`).expect(404);

    // A stranger never lists the project.
    expect((await stranger.get('/api/projects').expect(200)).body).toHaveLength(0);
  });

  it('rejects malformed ids and bodies', async () => {
    const owner = await account('Malformé');
    await owner.get('/api/projects/not-a-uuid').expect(400);
    await owner.post('/api/projects').send({ name: '', city: 'paris', surfaceM2: -3, finish: 'x' }).expect(400);
  });
});
