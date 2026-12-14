import { createHash, randomInt, randomUUID } from 'node:crypto';
import { BadRequestException, ConflictException, Injectable, NotFoundException, PayloadTooLargeException } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, count, desc, eq, gt, ne } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { challenges, devices, projects, proofs, steps } from '../database/schema.js';
import { ProjectAccess } from '../projects/project-access.service.js';
import { distanceM } from './geo.js';
import { publicJwk, verifySignature } from './signature.js';
import { PhotoStorage } from './storage.js';

export const MAX_PHOTO_BYTES = 6 * 1024 * 1024;
const SITE_RADIUS_M = 150;
const OFFLINE_AFTER_MIN = 10;
const WEAK_AFTER_H = 72;
const CHALLENGE_TTL_MS = 2 * 3600 * 1000;

export interface ProofMeta {
  stepId: string;
  capturedAt: string;
  lat: number;
  lng: number;
  accuracyM: number;
  deviceId: string;
  signature: string;
  challengeId?: string | null;
  note?: string | null;
}

@Injectable()
export class ProofsService {
  constructor(
    @InjectDrizzle() private readonly db: NodePgDatabase,
    private readonly access: ProjectAccess,
    private readonly storage: PhotoStorage,
  ) {}

  // --- Devices -------------------------------------------------------------

  async registerDevice(userId: string, jwk: Record<string, unknown>) {
    const key = publicJwk(jwk);
    if (!key) throw new BadRequestException('Clé de l’appareil invalide.');
    const [{ n }] = await this.db.select({ n: count() }).from(devices).where(eq(devices.userId, userId));
    if (n >= 10) throw new ConflictException('Trop d’appareils enregistrés pour ce compte.');
    const id = randomUUID();
    await this.db.insert(devices).values({ id, userId, publicKeyJwk: key });
    return { deviceId: id };
  }

  // --- Challenges ----------------------------------------------------------

  async createChallenge(userId: string, projectId: string, stepId: string, instruction: string) {
    await this.access.require(userId, projectId, ['owner']);
    await this.requireOpenStep(projectId, stepId);
    const row = {
      id: randomUUID(),
      projectId,
      stepId,
      code: String(randomInt(1000, 10000)),
      instruction,
      createdBy: userId,
      expiresAt: new Date(Date.now() + CHALLENGE_TTL_MS),
    };
    await this.db.insert(challenges).values(row);
    return { id: row.id, code: row.code, instruction, stepId, expiresAt: row.expiresAt };
  }

  async activeChallenges(userId: string, projectId: string) {
    await this.access.require(userId, projectId, ['owner', 'chef']);
    return this.db
      .select({ id: challenges.id, stepId: challenges.stepId, code: challenges.code, instruction: challenges.instruction, expiresAt: challenges.expiresAt, fulfilled: challenges.fulfilledBy })
      .from(challenges)
      .where(and(eq(challenges.projectId, projectId), gt(challenges.expiresAt, new Date(Date.now() - 24 * 3600 * 1000))))
      .orderBy(desc(challenges.createdAt));
  }

  // --- Proofs --------------------------------------------------------------

  async upload(userId: string, projectId: string, meta: ProofMeta, file: { buffer: Buffer; size: number } | undefined) {
    await this.access.require(userId, projectId, ['owner', 'chef']);
    if (!file?.buffer?.length) throw new BadRequestException('Photo manquante.');
    if (file.size > MAX_PHOTO_BYTES) throw new PayloadTooLargeException('Photo trop lourde.');
    const mime = sniff(file.buffer);
    if (!mime) throw new BadRequestException('Format de photo non accepté.');

    await this.requireOpenStep(projectId, meta.stepId);

    const captured = new Date(meta.capturedAt);
    const now = Date.now();
    if (Number.isNaN(captured.getTime()) || captured.getTime() > now + 2 * 60_000 || captured.getTime() < now - 30 * 24 * 3600_000) {
      throw new BadRequestException('Heure de prise de vue invalide.');
    }

    const [device] = await this.db.select().from(devices).where(and(eq(devices.id, meta.deviceId), eq(devices.userId, userId)));
    if (!device) throw new BadRequestException('Appareil inconnu. Rouvre l’app pour l’enregistrer.');

    const sha256 = createHash('sha256').update(file.buffer).digest('hex');
    const signed = { sha256, capturedAt: meta.capturedAt, lat: meta.lat, lng: meta.lng, accuracyM: meta.accuracyM, stepId: meta.stepId, challengeId: meta.challengeId ?? null };
    if (!verifySignature(device.publicKeyJwk, signed, meta.signature)) {
      throw new BadRequestException('Signature invalide : la photo ou ses informations ont été modifiées.');
    }

    let challengeId: string | null = null;
    if (meta.challengeId) {
      const [c] = await this.db.select().from(challenges).where(and(eq(challenges.id, meta.challengeId), eq(challenges.projectId, projectId)));
      if (c && c.stepId === meta.stepId && captured >= c.createdAt && captured <= c.expiresAt) challengeId = c.id;
    }

    const id = randomUUID();
    const storageKey = `${projectId}/${id}.${mime === 'image/jpeg' ? 'jpg' : 'webp'}`;
    const inserted = await this.db
      .insert(proofs)
      .values({
        id, projectId, stepId: meta.stepId, authorId: userId, deviceId: device.id, challengeId,
        storageKey, mime, bytes: file.size, sha256, signature: meta.signature, capturedAt: captured,
        lat: meta.lat, lng: meta.lng, accuracyM: meta.accuracyM, note: meta.note ?? null,
      })
      .onConflictDoNothing({ target: proofs.sha256 })
      .returning({ id: proofs.id });
    if (!inserted.length) {
      // The phone retries when an answer is lost: the same signed upload gets the same answer.
      const [existing] = await this.db.select({ id: proofs.id, authorId: proofs.authorId, signature: proofs.signature }).from(proofs).where(eq(proofs.sha256, sha256));
      if (existing && existing.authorId === userId && existing.signature === meta.signature) return { id: existing.id };
      throw new ConflictException('Cette photo a déjà été envoyée. Prends une nouvelle photo.');
    }
    await this.storage.put(storageKey, file.buffer);
    if (challengeId) {
      await this.db.update(challenges).set({ fulfilledBy: id }).where(and(eq(challenges.id, challengeId)));
    }
    return { id };
  }

  async list(userId: string, projectId: string) {
    await this.access.require(userId, projectId, ['owner', 'chef']);
    const [project] = await this.db.select({ lat: projects.siteLat, lng: projects.siteLng }).from(projects).where(eq(projects.id, projectId));
    const rows = await this.db.select().from(proofs).where(eq(proofs.projectId, projectId)).orderBy(desc(proofs.capturedAt));
    return rows.map((p) => {
      const delayMin = Math.max(0, Math.round((p.receivedAt.getTime() - p.capturedAt.getTime()) / 60_000));
      const dist = project.lat != null && project.lng != null ? Math.round(distanceM(project.lat, project.lng, p.lat, p.lng)) : null;
      return {
        id: p.id,
        stepId: p.stepId,
        capturedAt: p.capturedAt,
        receivedAt: p.receivedAt,
        note: p.note,
        // Exact coordinates never leave the server: only what they prove.
        distanceM: dist,
        onSite: dist == null ? null : dist <= SITE_RADIUS_M + p.accuracyM,
        accuracyM: Math.round(p.accuracyM),
        offline: delayMin >= OFFLINE_AFTER_MIN,
        weak: delayMin >= WEAK_AFTER_H * 60,
        delayMin,
        challengeId: p.challengeId,
        signed: true,
      };
    });
  }

  async image(userId: string, projectId: string, proofId: string) {
    await this.access.require(userId, projectId, ['owner', 'chef']);
    const [p] = await this.db.select().from(proofs).where(and(eq(proofs.id, proofId), eq(proofs.projectId, projectId)));
    if (!p) throw new NotFoundException('Preuve introuvable.');
    return { mime: p.mime, data: await this.storage.get(p.storageKey) };
  }

  /** The owner fixes the site's position from one of the proofs (e.g. the first one taken on site). */
  async setSiteFromProof(userId: string, projectId: string, proofId: string) {
    await this.access.require(userId, projectId, ['owner']);
    const [p] = await this.db.select().from(proofs).where(and(eq(proofs.id, proofId), eq(proofs.projectId, projectId)));
    if (!p) throw new NotFoundException('Preuve introuvable.');
    await this.db.update(projects).set({ siteLat: p.lat, siteLng: p.lng }).where(eq(projects.id, projectId));
  }

  private async requireOpenStep(projectId: string, stepId: string) {
    const [s] = await this.db.select().from(steps).where(and(eq(steps.id, stepId), eq(steps.projectId, projectId), ne(steps.status, 'validated')));
    if (!s) throw new ConflictException('Étape introuvable ou déjà validée.');
  }
}

/** Trust the bytes, not the client's content type. */
function sniff(b: Buffer): 'image/jpeg' | 'image/webp' | null {
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length > 12 && b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}

