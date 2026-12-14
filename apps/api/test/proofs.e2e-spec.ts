import { execSync } from 'node:child_process';
import { generateKeyPairSync, randomBytes, sign, createHash } from 'node:crypto';
import { rmSync } from 'node:fs';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { canonical } from '../src/proofs/signature.js';

const DB = process.env.TEST_DATABASE_URL ?? 'postgres://postgres@127.0.0.1:5432/batimboa_test';
process.env.DATABASE_URL = DB;
process.env.COOKIE_INSECURE = '1';
process.env.STORAGE_DIR = './storage-test';

let app: INestApplication;
const password = 'un-mot-de-passe-long';
const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
const jwk = publicKey.export({ format: 'jwk' });

async function account(name: string) {
  const agent = request.agent(app.getHttpServer());
  await agent.post('/api/auth/sign-up').send({ email: `${name}-${Date.now()}-${Math.random().toString(36).slice(2)}@example.test`, password, displayName: name }).expect(201);
  return agent;
}
const fakeJpeg = () => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), randomBytes(2000)]);

function metaFor(photo: Buffer, stepId: string, deviceId: string, extra: Record<string, unknown> = {}) {
  const fields = { sha256: createHash('sha256').update(photo).digest('hex'), capturedAt: new Date().toISOString(), lat: 3.8667, lng: 11.5167, accuracyM: 9, stepId, challengeId: (extra.challengeId as string) ?? null };
  const signature = sign('sha256', Buffer.from(canonical(fields)), { key: privateKey, dsaEncoding: 'ieee-p1363' }).toString('base64');
  const { sha256: _, ...rest } = fields;
  return { ...rest, deviceId, signature, ...extra };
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
  rmSync('./storage-test', { recursive: true, force: true });
});

describe('photo proofs', () => {
  it('accepts signed photos, refuses tampering, duplicates and strangers', async () => {
    const owner = await account('Proprio');
    const chef = await account('Paul');
    const stranger = await account('Inconnu');
    const { id: pid } = (await owner.post('/api/projects').send({ name: 'M', city: 'yaounde', surfaceM2: 100, finish: 'std' }).expect(201)).body;
    const { code } = (await owner.post(`/api/projects/${pid}/invites`).expect(201)).body;
    await chef.post('/api/join').send({ code }).expect(201);
    const stepId = (await owner.get(`/api/projects/${pid}`)).body.steps[0].id;

    await chef.post('/api/devices').send({ publicKeyJwk: { ...jwk, d: 'secret' } }).expect(400);
    const { deviceId } = (await chef.post('/api/devices').send({ publicKeyJwk: jwk }).expect(201)).body;

    // Owner sends a challenge; the chef answers it.
    const challenge = (await owner.post(`/api/projects/${pid}/challenges`).send({ stepId, instruction: 'Mur nord avec le code' }).expect(201)).body;
    expect(challenge.code).toMatch(/^\d{4}$/);
    await chef.post(`/api/projects/${pid}/challenges`).send({ stepId, instruction: 'Je triche' }).expect(404);

    const photo = fakeJpeg();
    const meta = metaFor(photo, stepId, deviceId, { challengeId: challenge.id });
    const ok = await chef.post(`/api/projects/${pid}/proofs`).field('meta', JSON.stringify(meta)).attach('photo', photo, 'p.jpg').expect(201);

    // Same photo again, anywhere: refused.
    const again = metaFor(photo, stepId, deviceId);
    await chef.post(`/api/projects/${pid}/proofs`).field('meta', JSON.stringify(again)).attach('photo', photo, 'p.jpg').expect(409);

    // Moved GPS after signing: refused.
    const other = fakeJpeg();
    const forged = { ...metaFor(other, stepId, deviceId), lat: 4.05 };
    await chef.post(`/api/projects/${pid}/proofs`).field('meta', JSON.stringify(forged)).attach('photo', other, 'p.jpg').expect(400);

    // Not an image: refused.
    const txt = Buffer.from('hello world, not a photo');
    await chef.post(`/api/projects/${pid}/proofs`).field('meta', JSON.stringify(metaFor(txt, stepId, deviceId))).attach('photo', txt, 'p.jpg').expect(400);

    // A stranger can neither upload, list nor read.
    await stranger.post(`/api/projects/${pid}/proofs`).field('meta', JSON.stringify(metaFor(fakeJpeg(), stepId, deviceId))).attach('photo', fakeJpeg(), 'p.jpg').expect(404);
    await stranger.get(`/api/projects/${pid}/proofs`).expect(404);
    await stranger.get(`/api/projects/${pid}/proofs/${ok.body.id}/image`).expect(404);

    // Owner sees flags, never coordinates; sets the site from the proof.
    let list = (await owner.get(`/api/projects/${pid}/proofs`).expect(200)).body;
    expect(list).toHaveLength(1);
    expect(list[0].lat).toBeUndefined();
    expect(list[0].challengeId).toBe(challenge.id);
    expect(list[0].offline).toBe(false);
    expect(list[0].onSite).toBeNull();
    await owner.post(`/api/projects/${pid}/proofs/${ok.body.id}/site`).expect(204);
    list = (await owner.get(`/api/projects/${pid}/proofs`).expect(200)).body;
    expect(list[0].onSite).toBe(true);

    const img = await owner.get(`/api/projects/${pid}/proofs/${ok.body.id}/image`).expect(200);
    expect(img.headers['content-type']).toBe('image/jpeg');
    expect(img.headers['cache-control']).toContain('no-store');

    const chs = (await chef.get(`/api/projects/${pid}/challenges`).expect(200)).body;
    expect(chs[0].fulfilled).toBe(ok.body.id);
  });

  it('flags photos taken offline and sent later', async () => {
    const owner = await account('Proprio2');
    const { id: pid } = (await owner.post('/api/projects').send({ name: 'M', city: 'douala', surfaceM2: 100, finish: 'eco' }).expect(201)).body;
    const stepId = (await owner.get(`/api/projects/${pid}`)).body.steps[0].id;
    const { deviceId } = (await owner.post('/api/devices').send({ publicKeyJwk: jwk }).expect(201)).body;
    const photo = fakeJpeg();
    const capturedAt = new Date(Date.now() - 5 * 3600_000).toISOString();
    const fields = { sha256: createHash('sha256').update(photo).digest('hex'), capturedAt, lat: 4.05, lng: 9.7, accuracyM: 12, stepId, challengeId: null };
    const signature = sign('sha256', Buffer.from(canonical(fields)), { key: privateKey, dsaEncoding: 'ieee-p1363' }).toString('base64');
    const meta = { capturedAt, lat: 4.05, lng: 9.7, accuracyM: 12, stepId, deviceId, signature };
    await owner.post(`/api/projects/${pid}/proofs`).field('meta', JSON.stringify(meta)).attach('photo', photo, 'p.jpg').expect(201);
    const [p] = (await owner.get(`/api/projects/${pid}/proofs`).expect(200)).body;
    expect(p.offline).toBe(true);
    expect(p.weak).toBe(false);
    expect(p.delayMin).toBeGreaterThanOrEqual(299);
  });
});
