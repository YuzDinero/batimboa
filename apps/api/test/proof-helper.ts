import { createHash, generateKeyPairSync, randomBytes, sign } from 'node:crypto';
import { canonical } from '../src/proofs/signature.js';

export const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
export const jwk = publicKey.export({ format: 'jwk' });
export const fakeJpeg = () => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), randomBytes(2000)]);

export function metaFor(photo: Buffer, stepId: string, deviceId: string, extra: Record<string, unknown> = {}) {
  const fields = { sha256: createHash('sha256').update(photo).digest('hex'), capturedAt: new Date().toISOString(), lat: 3.8667, lng: 11.5167, accuracyM: 9, stepId, challengeId: (extra.challengeId as string) ?? null };
  const signature = sign('sha256', Buffer.from(canonical(fields)), { key: privateKey, dsaEncoding: 'ieee-p1363' }).toString('base64');
  const { sha256: _, ...rest } = fields;
  return { ...rest, deviceId, signature, ...extra };
}
