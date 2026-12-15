import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MAX_DOCUMENT_BYTES } from '../src/documents/documents.service.js';

const db = process.env.TEST_DATABASE_URL ?? 'postgres://postgres@127.0.0.1:5432/batimboa_test';
process.env.DATABASE_URL = db;
process.env.COOKIE_INSECURE = '1';
process.env.BILLING_DEV_FREE = '1';

let app: INestApplication;
let owner: ReturnType<typeof request.agent>;
let project: string;
let documents: string;
const pdf = Buffer.from('%PDF-1.4\n% Document de test\n%%EOF');
const projectData = { name: 'Test dossier', city: 'douala', surfaceM2: 89, finish: 'std' };

async function account(displayName: string) {
  const agent = request.agent(app.getHttpServer());
  await agent.post('/api/auth/sign-up').send({
    email: `${randomUUID()}@example.test`, password: 'mot-de-passe-de-test', displayName,
  }).expect(201);
  return agent;
}

beforeAll(async () => {
  const connection = drizzle(db);
  try {
    await migrate(connection, { migrationsFolder: './drizzle' });
  } finally {
    await connection.$client.end();
  }
  const { AppModule } = await import('../src/app.module.js');
  app = (await Test.createTestingModule({ imports: [AppModule] }).compile()).createNestApplication();
  app.setGlobalPrefix('api');
  await app.init();
  owner = await account('Propriétaire');
  const { body } = await owner.post('/api/projects').send(projectData).expect(201);
  project = '/api/projects/' + body.id;
  documents = project + '/documents';
});

afterAll(async () => { await app?.close(); });

describe('Dossier du chantier', () => {
  it('accepte les deux pièces facultatives sans les transformer en preuves de chantier', async () => {
    await owner.get(documents).expect(200, []);
    const { body: title } = await owner.post(documents + '/titre-foncier').attach('file', pdf, 'propriété.pdf').expect(201);
    expect(title).toMatchObject({ name: 'propriété.pdf', kind: 'titre-foncier', bytes: pdf.length });
    expect(title.content).toBeUndefined();
    const jpg = Buffer.from('ffd8ffe00000ffd9', 'hex');
    const { body: permit } = await owner.post(documents + '/permis-de-construire').attach('file', jpg, 'permis.jpg').expect(201);
    await owner.get(documents).expect(200, [title, permit]);
    const download = await owner.get(documents + '/' + title.id).expect(200)
      .expect('Content-Type', /application\/pdf/).expect('Content-Disposition', /attachment/).expect('Cache-Control', /no-store/);
    expect(download.body).toEqual(pdf);
    const { body: view } = await owner.get(project).expect(200);
    expect(view.lastProofAt).toBeNull();
    await owner.post(project + '/steps/' + view.steps[0].id + '/submit').expect(409);
    await owner.delete(documents + '/' + title.id).expect(204);
    await owner.get(documents + '/' + title.id).expect(404);
    await owner.get(documents).expect(200, [permit]);
    await owner.delete(documents + '/' + permit.id).expect(204);
  });

  it('réserve chaque opération au propriétaire et isole les chantiers', async () => {
    const chef = await account('Chef');
    const stranger = await account('Autre');
    const { body: invite } = await owner.post(project + '/invites').expect(201);
    await chef.post('/api/join').send({ code: invite.code }).expect(201);
    const { body } = await owner.post(documents + '/titre-foncier').attach('file', pdf, 'titre.pdf').expect(201);
    await request(app.getHttpServer()).get(documents).expect(401);
    for (const agent of [chef, stranger]) {
      await agent.get(documents).expect(404);
      await agent.get(documents + '/' + body.id).expect(404);
      await agent.post(documents + '/titre-foncier').attach('file', pdf, 'test.pdf').expect(404);
      await agent.delete(documents + '/' + body.id).expect(404);
    }
    const { body: other } = await owner.post('/api/projects').send(projectData).expect(201);
    const wrongPath = '/api/projects/' + other.id + '/documents/' + body.id;
    await owner.get(wrongPath).expect(404);
    await owner.delete(wrongPath).expect(404);
    await owner.delete(documents + '/' + body.id).expect(204);
  });

  it('refuse les formats, tailles et catégories non pris en charge', async () => {
    await owner.post(documents + '/autre').attach('file', pdf, 'test.pdf').expect(400);
    await owner.post(documents + '/titre-foncier').expect(400);
    await owner.post(documents + '/titre-foncier').attach('file', Buffer.from('texte'), 'test.pdf').expect(400);
    await owner.post(documents + '/titre-foncier').attach('file', Buffer.alloc(MAX_DOCUMENT_BYTES + 1), 'test.pdf').expect(413);
  });
});
