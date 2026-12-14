import { createHash, randomInt } from 'node:crypto';

/** No 0/O, 1/I/L: codes are read aloud and typed from WhatsApp. */
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const pick = (n: number) => Array.from({ length: n }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');

/** Short public project reference, e.g. "A27". */
export const newProjectCode = () => `${ALPHABET[randomInt(23)]}${randomInt(10, 100)}`;

/** Invitation code, e.g. "BAT-A27-K4P9QX". 6 random characters ≈ 30 bits, single use, expires. */
export const newInviteCode = (projectCode: string) => `BAT-${projectCode}-${pick(6)}`;

export const normalizeCode = (code: string) => code.trim().toUpperCase().replace(/\s+/g, '');
export const hashCode = (code: string) => createHash('sha256').update(normalizeCode(code)).digest('hex');
