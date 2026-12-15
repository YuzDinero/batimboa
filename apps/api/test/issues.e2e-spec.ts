import { execSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createHash, sign } from 'node:crypto';
import { canonical } from '../src/proofs/signature.js';
import { fakeJpeg, jwk, metaFor, privateKey } from './proof-helper.js';

const DB = process.env.TEST_DATABASE_URL ?? 'postgres://postgres@127.0.0.1:5432/batimboa_test';
process.env.DATABASE_URL = DB;
process.env.COOKIE_INSECURE = '1';
process.env.BILLING_DEV_FREE = '1';
process.env.STORAGE_DIR = './storage-test-issues';

let app: INestApplication;
const password = 'un-mot-de-passe-long';
async function account(name: string) {
  const agent = request.agent(app.getHttpServer());
  await agent.post('/api/auth/sign-up').send({ email: `${name}-${Date.now()}-${Math.random().toString(36).slice(2)}@example.test`, password, displayName: name }).expect(201);
  return agent;
}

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
  rmSync('./storage-test-issues', { recursive: true, force: true });
});

describe('issues', () => {
  it('owner raises, chef answers, a defect blocks validation until resolved', async () => {
    const owner = await account('Proprio');
    const chef = await account('Paul');
    const stranger = await account('Inconnu');
    const { id: pid } = (await owner.post('/api/projects').send({ name: 'M', city: 'douala', surfaceM2: 100, finish: 'std' }).expect(201)).body;
    const { code } = (await owner.post(`/api/projects/${pid}/invites`).expect(201)).body;
    await chef.post('/api/join').send({ code }).expect(201);
    const view = (await owner.get(`/api/projects/${pid}`).expect(200)).body;
    const stepId = view.steps[0].id;
    expect(view.lastProofAt).toBeNull();
    expect(view.siteLat).toBeUndefined();

    // Photo and submission, so the step is ready for validation.
    const { deviceId } = (await chef.post('/api/devices').send({ publicKeyJwk: jwk }).expect(201)).body;
    const photo = fakeJpeg();
    await chef.post(`/api/projects/${pid}/proofs`).field('meta', JSON.stringify(metaFor(photo, stepId, deviceId))).attach('photo', photo, 'p.jpg').expect(201);
    expect((await owner.get(`/api/projects/${pid}`)).body.lastProofAt).not.toBeNull();
    await chef.post(`/api/projects/${pid}/steps/${stepId}/submit`).expect(204);

    // Only the owner raises an issue; strangers see nothing.
    await chef.post(`/api/projects/${pid}/issues`).send({ stepId, kind: 'retard', description: 'Je me plains' }).expect(404);
    await stranger.get(`/api/projects/${pid}/issues`).expect(404);
    await owner.post(`/api/projects/${pid}/issues`).send({ stepId, kind: 'inconnu', description: 'xxxxx' }).expect(400);
    const { id: issueId } = (await owner.post(`/api/projects/${pid}/issues`).send({ stepId, kind: 'malfacon', description: 'Fissure sur le mur nord' }).expect(201)).body;

    // A defect blocks validation.
    await owner.post(`/api/projects/${pid}/steps/${stepId}/validate`).expect(409);

    // Only the chef answers; the owner closes.
    await owner.post(`/api/projects/${pid}/issues/${issueId}/answer`).send({ answer: 'Je réponds à sa place' }).expect(404);
    await chef.post(`/api/projects/${pid}/issues/${issueId}/answer`).send({ answer: 'Je reprends le mur lundi.', newDate: '2027-01' }).expect(204);
    const [issue] = (await chef.get(`/api/projects/${pid}/issues`).expect(200)).body;
    expect(issue).toMatchObject({ status: 'answered', answer: 'Je reprends le mur lundi.', newDate: '2027-01' });
    await chef.post(`/api/projects/${pid}/issues/${issueId}/resolve`).expect(404);
    await owner.post(`/api/projects/${pid}/issues/${issueId}/resolve`).expect(204);
    await owner.post(`/api/projects/${pid}/issues/${issueId}/resolve`).expect(409);
    await chef.post(`/api/projects/${pid}/issues/${issueId}/answer`).send({ answer: 'Trop tard pour répondre' }).expect(409);

    await owner.post(`/api/projects/${pid}/steps/${stepId}/validate`).expect(204);
  });
});
