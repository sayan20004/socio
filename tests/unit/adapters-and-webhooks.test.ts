import crypto from 'node:crypto';
import { afterEach, describe, expect, it } from 'vitest';
import { buildPrompts, runAIWorkflow } from '@social-ai/ai';
import { resetEnvCache } from '@social-ai/config';
import { postAudienceSchema } from '@social-ai/validation';
import { computeOverallPostStatus } from '@social-ai/database';
import {
  FacebookPageAdapter,
  InstagramProfessionalAdapter,
  normalizeFetchException,
  normalizeMetaError,
  verifyMetaWebhookChallenge,
  verifyMetaWebhookSignature,
} from '@social-ai/integrations';

describe('Platform Adapters & Error Normalization', () => {
  const fb = new FacebookPageAdapter();
  const ig = new InstagramProfessionalAdapter();

  it('allows text-only on Facebook Pages but requires media on Instagram Professional', () => {
    expect(fb.validatePost({ caption: 'Hello Page', hashtags: [], media: [] }).valid).toBe(true);
    expect(
      fb.validatePost({
        caption: '',
        hashtags: [],
        media: [],
        gifUrl: 'https://media.giphy.com/media/abc/giphy.gif',
      }).valid
    ).toBe(true);
    expect(fb.validatePost({ caption: '', hashtags: [], media: [] }).valid).toBe(false);
    expect(postAudienceSchema.safeParse({ type: 'public', countries: [] }).success).toBe(true);
    expect(postAudienceSchema.safeParse({ type: 'restricted', countries: [] }).success).toBe(false);
    expect(postAudienceSchema.safeParse({ type: 'restricted', countries: ['IN', 'US'] }).success).toBe(
      true
    );
    const igText = ig.validatePost({ caption: 'Hello IG', hashtags: [], media: [] });
    expect(igText.valid).toBe(false);
    expect(igText.errors[0]?.code).toBe('IG_MEDIA_REQUIRED');

    const igWithImg = ig.validatePost({
      caption: 'Hello IG',
      hashtags: ['#launch'],
      media: [{ mediaType: 'image', sizeBytes: 100_000, mimeType: 'image/jpeg' }],
    });
    expect(igWithImg.valid).toBe(true);
  });

  it('rejects captions over Instagram limit and too many hashtags', () => {
    const res = ig.validatePost({
      caption: 'x'.repeat(2300),
      hashtags: Array.from({ length: 32 }, (_, i) => `#t${i}`),
      media: [{ mediaType: 'image', sizeBytes: 1000, mimeType: 'image/jpeg' }],
    });
    expect(res.valid).toBe(false);
    expect(res.errors.map((e) => e.code)).toContain('IG_CAPTION_TOO_LONG');
    expect(res.errors.map((e) => e.code)).toContain('IG_TOO_MANY_HASHTAGS');
  });

  it('normalizes Meta auth, permission, rate-limit, and ambiguous dispatch errors', () => {
    const authErr = normalizeMetaError(401, { error: { code: 190, message: 'Token expired' } });
    expect(authErr.classification).toBe('auth_error');
    expect(authErr.retryable).toBe(false);
    expect(authErr.requiresReconnect).toBe(true);

    const permErr = normalizeMetaError(403, { error: { code: 200, message: 'Missing scope' } });
    expect(permErr.classification).toBe('permission_error');
    expect(permErr.requiresReconnect).toBe(true);

    const rlErr = normalizeMetaError(429, { error: { code: 17, message: 'Limit reached' } });
    expect(rlErr.classification).toBe('rate_limited');
    expect(rlErr.retryable).toBe(true);

    const timeoutErr = normalizeFetchException(new Error('network timeout'), 'dispatch');
    expect(timeoutErr.classification).toBe('ambiguous_timeout');
    expect(timeoutErr.ambiguous).toBe(true);
    expect(timeoutErr.retryable).toBe(false);
  });

  it('computes independent overall post status without hiding failures', () => {
    expect(computeOverallPostStatus(['published', 'failed'])).toBe('partial_success');
    expect(computeOverallPostStatus(['published', 'published'])).toBe('published');
    expect(computeOverallPostStatus(['scheduled', 'failed'])).toBe('scheduled');
    expect(computeOverallPostStatus(['needs_reconciliation', 'published'])).toBe('needs_reconciliation');
    expect(computeOverallPostStatus([])).toBe('draft');
  });
});

describe('Meta Webhook Verification', () => {
  const prevSecret = process.env.META_APP_SECRET;
  const prevVerify = process.env.META_WEBHOOK_VERIFY_TOKEN;

  afterEach(() => {
    process.env.META_APP_SECRET = prevSecret;
    process.env.META_WEBHOOK_VERIFY_TOKEN = prevVerify;
    resetEnvCache();
  });

  it('verifies hub challenge and HMAC-SHA256 signatures using timing-safe comparison', () => {
    process.env.META_APP_SECRET = 'test-meta-secret-1234';
    process.env.META_WEBHOOK_VERIFY_TOKEN = 'verify-token-xyz';
    resetEnvCache();

    expect(verifyMetaWebhookChallenge('subscribe', 'verify-token-xyz', 'challenge123')).toBe(
      'challenge123'
    );
    expect(verifyMetaWebhookChallenge('subscribe', 'wrong-token', 'challenge123')).toBeNull();

    const body = JSON.stringify({ object: 'page', entry: [] });
    const sig = `sha256=${crypto.createHmac('sha256', 'test-meta-secret-1234').update(body).digest('hex')}`;
    expect(verifyMetaWebhookSignature(body, sig)).toBe(true);
    expect(verifyMetaWebhookSignature(`${body} `, sig)).toBe(false);
    expect(verifyMetaWebhookSignature(body, 'sha256=deadbeef')).toBe(false);
  });
});

describe('AI Workflows', () => {
  const prevGemini = process.env.GEMINI_API_KEY;
  const prevDev = process.env.ALLOW_AI_DEV_TEMPLATES;

  afterEach(() => {
    process.env.GEMINI_API_KEY = prevGemini;
    process.env.ALLOW_AI_DEV_TEMPLATES = prevDev;
    resetEnvCache();
  });

  it('injects language and prohibited claims into prompts', () => {
    const prompts = buildPrompts({
      workflow: 'caption',
      prompt: 'Monsoon tea launch',
      platform: 'instagram',
      language: 'bn',
      count: 2,
      calendarDays: 7,
      brand: {
        brandName: 'Chai Craft',
        prohibitedClaims: ['Cures diseases'],
      },
    });
    expect(prompts.system).toContain('Bengali');
    expect(prompts.system).toContain('Cures diseases');
    expect(prompts.system).toContain('Chai Craft');
  });

  it('refuses silently faking AI responses when keys are absent, and labels explicit dev templates', async () => {
    delete process.env.GEMINI_API_KEY;
    process.env.ALLOW_AI_DEV_TEMPLATES = 'true';
    resetEnvCache();

    await expect(
      runAIWorkflow({
        workflow: 'caption',
        prompt: 'Launch post',
        platform: 'facebook',
        language: 'en',
        count: 2,
        calendarDays: 7,
        allowDevTemplate: false,
      })
    ).rejects.toThrow(/No live AI provider is configured/);

    const tpl = await runAIWorkflow({
      workflow: 'caption',
      prompt: 'Launch post',
      platform: 'facebook',
      language: 'hi',
      count: 2,
      calendarDays: 7,
      allowDevTemplate: true,
    });
    expect(tpl.provider).toBe('local-template');
    expect(tpl.isDevelopmentTemplate).toBe(true);
  });
});
