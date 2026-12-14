import { idb } from './idb';

/**
 * Each phone holds its own P-256 key. The private key is created non-extractable:
 * the browser stores it in IndexedDB but no script can ever read its bytes.
 * The server only knows the public key, so a photo signed here can't be forged elsewhere.
 */
export interface DeviceKey { privateKey: CryptoKey; publicJwk: JsonWebKey; deviceId: string | null; }

export interface SignedFields {
  sha256: string; capturedAt: string; lat: number; lng: number; accuracyM: number; stepId: string; challengeId?: string | null;
}

/** The exact bytes the phone signs. Keep in sync with apps/api/src/proofs/signature.ts. */
export const canonical = (f: SignedFields) =>
  ['batimboa-proof-v1', f.sha256, f.capturedAt, f.lat, f.lng, f.accuracyM, f.stepId, f.challengeId ?? ''].join('|');

const keyName = (userId: string) => `device:${userId}`;

export async function deviceKey(userId: string): Promise<DeviceKey> {
  const existing = await idb.get<DeviceKey>('keys', keyName(userId));
  if (existing) return existing;
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign', 'verify']);
  const full = await crypto.subtle.exportKey('jwk', pair.publicKey);
  const key: DeviceKey = { privateKey: pair.privateKey, publicJwk: { kty: full.kty, crv: full.crv, x: full.x, y: full.y }, deviceId: null };
  await idb.put('keys', key, keyName(userId));
  return key;
}

export async function setDeviceId(userId: string, deviceId: string | null) {
  const key = await deviceKey(userId);
  await idb.put('keys', { ...key, deviceId }, keyName(userId));
}

export async function sha256Hex(data: Blob): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', await data.arrayBuffer());
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** ECDSA P-256 / SHA-256. WebCrypto returns raw r||s (IEEE P1363), which the server expects. */
export async function sign(key: CryptoKey, fields: SignedFields): Promise<string> {
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, new TextEncoder().encode(canonical(fields)));
  let bin = '';
  for (const b of new Uint8Array(sig)) bin += String.fromCharCode(b);
  return btoa(bin);
}
