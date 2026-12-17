import { describe, expect, it } from 'vitest';
import {
  decryptJson,
  encryptJson,
  redactValue,
  signMediaToken,
  verifyMediaToken,
} from '@social-ai/config';
import { hasPermission, hashPassword, signSessionToken, verifyPassword, verifySessionToken } from '@social-ai/auth';
import {
  aiGenerateRequestSchema,
  normalizeHashtag,
  registerSchema,
  timezoneSchema,
} from '@social-ai/validation';

describe('Crypto & Token Safety', () => {
  it('round-trips AES-256-GCM encryption and rejects tampering', () => {
    const secret = { accessToken: 'EAAtestToken1234567890', tokenType: 'bearer' };
    const encrypted = encryptJson(secret);
    expect(encrypted.ciphertext).not.toContain('EAAtestToken');
    const decrypted = decryptJson<typeof secret>(encrypted);
    expect(decrypted).toEqual(secret);

    const tampered = { ...encrypted, authTag: Buffer.from('0123456789abcdef').toString('base64') };
    expect(() => decryptJson(tampered)).toThrow();
  });

  it('signs and verifies short-lived HMAC media URL tokens', () => {
    const future = Math.floor(Date.now() / 1000) + 300;
    const past = Math.floor(Date.now() / 1000) - 10;
    const sig = signMediaToken('m1', 'w1', future);
    expect(verifyMediaToken('m1', 'w1', future, sig)).toBe(true);
    expect(verifyMediaToken('m1', 'w2', future, sig)).toBe(false);
    expect(verifyMediaToken('m1', 'w1', past, signMediaToken('m1', 'w1', past))).toBe(false);
  });

  it('redacts sensitive keys and token strings from logs', () => {
    const redacted = redactValue({
      accessToken: 'EAABsbCS12345678901234567890',
      nested: { passwordHash: 'scrypt:abc:def', note: 'Header Bearer eyJhbGciOiJIUzI1NiJ9.foo' },
      ok: 'safe-value',
    }) as Record<string, unknown>;

    expect(redacted.accessToken).toBe('[REDACTED]');
    expect((redacted.nested as Record<string, unknown>).passwordHash).toBe('[REDACTED]');
    expect((redacted.nested as Record<string, unknown>).note).toBe('Header Bearer [REDACTED]');
    expect(redacted.ok).toBe('safe-value');
  });
});

describe('Auth Hashing, JWT Sessions & RBAC', () => {
  it('hashes passwords with scrypt and verifies accurately', async () => {
    const hash = await hashPassword('StrongPass!2026');
    expect(hash.startsWith('scrypt:')).toBe(true);
    expect(await verifyPassword('StrongPass!2026', hash)).toBe(true);
    expect(await verifyPassword('WrongPass', hash)).toBe(false);
  });

  it('signs and verifies JWT sessions and rejects altered tokens', async () => {
    const token = await signSessionToken({
      sub: '507f1f77bcf86cd799439011',
      email: 'owner@test.com',
      name: 'Owner',
      wid: '507f1f77bcf86cd799439012',
    });
    const claims = await verifySessionToken(token);
    expect(claims?.email).toBe('owner@test.com');
    expect(await verifySessionToken(`${token}x`)).toBeNull();
  });

  it('enforces strict RBAC permission matrix', () => {
    expect(hasPermission('owner', 'workspace:delete')).toBe(true);
    expect(hasPermission('admin', 'workspace:delete')).toBe(false);
    expect(hasPermission('admin', 'social:manage')).toBe(true);
    expect(hasPermission('editor', 'post:schedule')).toBe(true);
    expect(hasPermission('editor', 'social:manage')).toBe(false);
    expect(hasPermission('approver', 'post:approve')).toBe(true);
    expect(hasPermission('approver', 'post:publish')).toBe(false);
    expect(hasPermission('viewer', 'post:read')).toBe(true);
    expect(hasPermission('viewer', 'post:create')).toBe(false);
  });
});

describe('Validation Schemas', () => {
  it('validates registration, timezone, AI workflows, and hashtags', () => {
    expect(registerSchema.safeParse({ name: 'A', email: 'bad', password: '123' }).success).toBe(false);
    expect(
      registerSchema.safeParse({
        name: 'Aarav Sen',
        email: 'aarav@example.com',
        password: 'Password123!',
        timezone: 'Asia/Kolkata',
      }).success
    ).toBe(true);

    expect(timezoneSchema.safeParse('Asia/Dhaka').success).toBe(true);
    expect(timezoneSchema.safeParse('Not/A_Zone').success).toBe(false);
    expect(normalizeHashtag('  Launch Day ')).toBe('#LaunchDay');
    expect(
      aiGenerateRequestSchema.safeParse({
        workflow: 'caption',
        prompt: 'Promote our Diwali discount',
        language: 'bn',
      }).success
    ).toBe(true);
  });
});
