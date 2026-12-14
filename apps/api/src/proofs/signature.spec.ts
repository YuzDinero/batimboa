import { generateKeyPairSync, sign } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { distanceM } from './geo.js';
import { canonical, publicJwk, verifySignature, type SignedFields } from './signature.js';

const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
const jwk = publicKey.export({ format: 'jwk' }) as Record<string, unknown>;
const fields: SignedFields = { sha256: 'ab'.repeat(32), capturedAt: '2026-12-14T10:12:00.000Z', lat: 3.87, lng: 11.52, accuracyM: 8, stepId: 's1' };
const sig = sign('sha256', Buffer.from(canonical(fields)), { key: privateKey, dsaEncoding: 'ieee-p1363' }).toString('base64');

describe('proof signatures', () => {
  it('accepts the signed fields', () => expect(verifySignature(jwk, fields, sig)).toBe(true));
  it('rejects any change', () => {
    expect(verifySignature(jwk, { ...fields, lat: 3.88 }, sig)).toBe(false);
    expect(verifySignature(jwk, { ...fields, capturedAt: '2026-12-15T10:12:00.000Z' }, sig)).toBe(false);
    expect(verifySignature(jwk, fields, Buffer.alloc(64).toString('base64'))).toBe(false);
  });
  it('refuses private keys and other curves', () => {
    expect(publicJwk({ ...jwk, d: 'x' })).toBeNull();
    expect(publicJwk({ kty: 'RSA' })).toBeNull();
    expect(publicJwk(jwk)).not.toBeNull();
  });
});

describe('distance', () => {
  it('is about 111 m for 0.001° of latitude', () => {
    expect(Math.round(distanceM(3.87, 11.52, 3.871, 11.52))).toBe(111);
  });
});
