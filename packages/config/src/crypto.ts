import crypto from 'node:crypto';
import type { EncryptedPayload } from '@social-ai/types';
import { getAuthSecret, getEnv } from './env';

const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH = 12;

function resolveEncryptionKey(): Buffer {
  const env = getEnv();
  const raw = env.TOKEN_ENCRYPTION_KEY;

  if (raw) {
    if (/^[0-9a-fA-F]{64}$/.test(raw)) {
      return Buffer.from(raw, 'hex');
    }
    const base64Buf = Buffer.from(raw, 'base64');
    if (base64Buf.length === 32) {
      return base64Buf;
    }
    return crypto.createHash('sha256').update(raw).digest();
  }

  if (env.NODE_ENV === 'production') {
    throw new Error('TOKEN_ENCRYPTION_KEY (32 bytes hex or base64) is required in production.');
  }

  return crypto.createHash('sha256').update(`dev-token-key:${getAuthSecret(env)}`).digest();
}

export function encryptJson<T>(value: T): EncryptedPayload {
  const key = resolveEncryptionKey();
  const iv = crypto.randomBytes(IV_LENGTH);
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv);

  const plaintext = Buffer.from(JSON.stringify(value), 'utf8');
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return {
    version: 1,
    iv: iv.toString('base64'),
    authTag: authTag.toString('base64'),
    ciphertext: ciphertext.toString('base64'),
  };
}

export function decryptJson<T>(payload: EncryptedPayload): T {
  const key = resolveEncryptionKey();
  const iv = Buffer.from(payload.iv, 'base64');
  const authTag = Buffer.from(payload.authTag, 'base64');
  const ciphertext = Buffer.from(payload.ciphertext, 'base64');

  const decipher = crypto.createDecipheriv(ALGORITHM, key, iv);
  decipher.setAuthTag(authTag);

  const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
  return JSON.parse(decrypted) as T;
}

export function sha256Hex(input: string | Buffer): string {
  return crypto.createHash('sha256').update(input).digest('hex');
}

export function randomTokenHex(bytes = 32): string {
  return crypto.randomBytes(bytes).toString('hex');
}

export function timingSafeEqualString(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function getMediaSigningSecret(): string {
  const env = getEnv();
  return env.MEDIA_SIGNING_SECRET ?? env.TOKEN_ENCRYPTION_KEY ?? getAuthSecret(env);
}

export function signMediaToken(mediaId: string, workspaceId: string, expiresAtEpochSec: number): string {
  const message = `${mediaId}:${workspaceId}:${expiresAtEpochSec}`;
  return crypto.createHmac('sha256', getMediaSigningSecret()).update(message).digest('hex');
}

export function verifyMediaToken(
  mediaId: string,
  workspaceId: string,
  expiresAtEpochSec: number,
  signature: string
): boolean {
  if (!Number.isFinite(expiresAtEpochSec) || expiresAtEpochSec < Math.floor(Date.now() / 1000)) {
    return false;
  }
  const expected = signMediaToken(mediaId, workspaceId, expiresAtEpochSec);
  return timingSafeEqualString(expected, signature);
}
