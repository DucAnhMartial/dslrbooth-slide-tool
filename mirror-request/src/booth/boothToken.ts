import { createHash, randomBytes } from 'crypto';

/** A booth's Agent connect code: 32 random bytes, base64url. Shown once, never stored. */
export function newBoothToken(): string {
  return randomBytes(32).toString('base64url');
}

/** What the store keeps instead of the code. A random 256-bit code needs no slow hash. */
export function hashBoothToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}
