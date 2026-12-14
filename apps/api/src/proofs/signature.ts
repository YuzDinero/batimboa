import { createPublicKey, verify } from 'node:crypto';

export interface SignedFields {
  sha256: string;
  capturedAt: string;
  lat: number;
  lng: number;
  accuracyM: number;
  stepId: string;
  challengeId?: string | null;
}

/** The exact bytes the phone signs. Keep in sync with apps/web/src/app/core/proof-signing.ts. */
export const canonical = (f: SignedFields) =>
  ['batimboa-proof-v1', f.sha256, f.capturedAt, f.lat, f.lng, f.accuracyM, f.stepId, f.challengeId ?? ''].join('|');

/** ECDSA P-256 / SHA-256, signature in IEEE P1363 (raw r||s) as WebCrypto produces it. */
export function verifySignature(publicKeyJwk: Record<string, unknown>, fields: SignedFields, signatureB64: string): boolean {
  try {
    const key = createPublicKey({ key: publicKeyJwk as never, format: 'jwk' });
    if (key.asymmetricKeyType !== 'ec' || key.asymmetricKeyDetails?.namedCurve !== 'prime256v1') return false;
    return verify('sha256', Buffer.from(canonical(fields)), { key, dsaEncoding: 'ieee-p1363' }, Buffer.from(signatureB64, 'base64'));
  } catch {
    return false;
  }
}

/** Accepts only P-256 public JWKs, and keeps only the public members. */
export function publicJwk(jwk: Record<string, unknown>): Record<string, unknown> | null {
  if (jwk.kty !== 'EC' || jwk.crv !== 'P-256' || typeof jwk.x !== 'string' || typeof jwk.y !== 'string' || 'd' in jwk) return null;
  try {
    createPublicKey({ key: { kty: 'EC', crv: 'P-256', x: jwk.x, y: jwk.y } as never, format: 'jwk' });
  } catch {
    return null;
  }
  return { kty: 'EC', crv: 'P-256', x: jwk.x, y: jwk.y };
}
