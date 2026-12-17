import {
  AppError,
  getEnv,
  IntegrationNotConfiguredError,
  isGeminiConfigured,
} from '@social-ai/config';
import type { AIProviderName, AIWorkflowType, ContentLanguage } from '@social-ai/types';

export const PROMPT_VERSION = 'v1.0.0';

export interface BrandContext {
  brandName?: string;
  businessDescription?: string;
  targetAudience?: string;
  writingTone?: string;
  productsServices?: string;
  goals?: string[];
  prohibitedClaims?: string[];
  stylePreferences?: string;
  defaultCallToAction?: string;
}

export interface AIWorkflowInput {
  workflow: AIWorkflowType;
  prompt: string;
  platform: 'facebook' | 'instagram' | 'both';
  language: ContentLanguage;
  tone?: string;
  count: number;
  campaignGoal?: string;
  calendarDays: number;
  existingComment?: string;
  analyticsContext?: string;
  brand?: BrandContext;
  provider?: 'gemini';
  allowDevTemplate?: boolean;
}

export interface AIGenerationResult {
  provider: AIProviderName;
  model: string;
  promptVersion: string;
  output: Record<string, unknown>;
  tokenUsage: {
    promptTokens: number | null;
    completionTokens: number | null;
    totalTokens: number | null;
  };
  latencyMs: number;
  isDevelopmentTemplate: boolean;
}

const LANGUAGE_LABELS: Record<ContentLanguage, string> = {
  en: 'English',
  hi: 'Hindi (Devanagari script, natural everyday marketing tone)',
  bn: 'Bengali (Bangla script, natural everyday marketing tone)',
};

function buildBrandBlock(brand?: BrandContext): string {
  if (!brand) return 'No brand profile configured yet.';
  const lines: string[] = [];
  if (brand.brandName) lines.push(`Brand Name: ${brand.brandName}`);
  if (brand.businessDescription) lines.push(`Business: ${brand.businessDescription}`);
  if (brand.productsServices) lines.push(`Products/Services: ${brand.productsServices}`);
  if (brand.targetAudience) lines.push(`Target Audience: ${brand.targetAudience}`);
  if (brand.writingTone) lines.push(`Tone: ${brand.writingTone}`);
  if (brand.goals?.length) lines.push(`Goals: ${brand.goals.join('; ')}`);
  if (brand.prohibitedClaims?.length) {
    lines.push(`PROHIBITED CLAIMS (never include): ${brand.prohibitedClaims.join('; ')}`);
  }
  if (brand.stylePreferences) lines.push(`Style: ${brand.stylePreferences}`);
  if (brand.defaultCallToAction) lines.push(`Default CTA: ${brand.defaultCallToAction}`);
  return lines.length > 0 ? lines.join('\n') : 'No brand profile configured yet.';
}

export function buildPrompts(input: AIWorkflowInput): { system: string; user: string } {
  const langLabel = LANGUAGE_LABELS[input.language];
  const system = [
    `You are PulseDeck's structured social media strategist (${PROMPT_VERSION}).`,
    `Target language: ${langLabel}. Write ALL user-facing copy strictly in that language.`,
    `Target platform(s): ${input.platform}.`,
    'Always return ONLY valid JSON matching the exact requested shape with no markdown fences.',
    'Never invent fake analytics metrics or guarantee business outcomes. Never violate prohibited claims.',
    'Brand Profile:',
    buildBrandBlock(input.brand),
  ].join('\n');

  const toneNote = input.tone ? `Requested tone override: ${input.tone}.` : '';

  let user: string;
  switch (input.workflow) {
    case 'caption':
      user = `Create ${input.count} social media caption variants for: ${input.prompt}. ${toneNote}
Return JSON: {"variants":[{"hook":"...","caption":"...","cta":"...","hashtags":["#tag1"],"platformTip":"..."}]}`;
      break;
    case 'hashtags':
      user = `Suggest grouped relevant hashtags (total up to ${Math.min(input.count * 5, 30)}) for: ${input.prompt}.
Return JSON: {"primary":["#tag"],"niche":["#tag"],"community":["#tag"],"notes":"..."}`;
      break;
    case 'content_plan':
      user = `Create a ${input.calendarDays}-day content calendar for: ${input.prompt}. Campaign goal: ${input.campaignGoal ?? 'awareness and engagement'}.
Return JSON: {"summary":"...","items":[{"day":1,"pillar":"...","platform":"both","format":"image","topic":"...","captionDraft":"...","hashtags":["#tag"],"bestTimeNote":"..."}]}`;
      break;
    case 'strategy':
      user = `Develop an actionable social media strategy for: ${input.prompt}. Goal: ${input.campaignGoal ?? 'growth'}.
Return JSON: {"objective":"...","audienceInsight":"...","contentPillars":[{"name":"...","purpose":"...","ratio":"40%"}],"cadence":"...","experiments":["..."],"avoid":["..."]}`;
      break;
    case 'creative':
      user = `Create ${input.count} creative concepts / reel scripts and visual image prompts for: ${input.prompt}. ${toneNote}
Return JSON: {"concepts":[{"title":"...","format":"reel|image|carousel","hook":"...","scriptOrLayout":"...","imagePrompt":"...","captionIdea":"..."}]}`;
      break;
    case 'analytics_insights':
      user = `Interpret ONLY the real provided metrics (never fabricate numbers or assume unavailable metrics are zero).
Collected metrics: ${input.analyticsContext ?? 'No collected metrics available.'}
Question: ${input.prompt}
Return JSON: {"summary":"...","observations":["..."],"missingDataNotes":["..."],"recommendations":["..."]}`;
      break;
    case 'engagement_reply':
      user = `Draft ${Math.min(input.count, 5)} polite, brand-aligned reply suggestions requiring human approval.
Incoming comment/message: ${input.existingComment ?? input.prompt}
Extra instructions: ${input.prompt}
Return JSON: {"replies":[{"tone":"...","text":"...","needsEscalation":false}]}`;
      break;
  }

  return { system, user };
}

function parseJsonSafe(raw: string): Record<string, unknown> {
  const cleaned = raw
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim();
  const parsed = JSON.parse(cleaned) as unknown;
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('AI provider did not return a JSON object.');
  }
  return parsed as Record<string, unknown>;
}

async function callGemini(
  system: string,
  user: string,
  timeoutMs: number
): Promise<Omit<AIGenerationResult, 'latencyMs' | 'isDevelopmentTemplate'>> {
  const env = getEnv();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(env.GEMINI_MODEL)}:generateContent?key=${encodeURIComponent(env.GEMINI_API_KEY!)}`;
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents: [{ role: 'user', parts: [{ text: user }] }],
        generationConfig: {
          temperature: 0.7,
          responseMimeType: 'application/json',
        },
      }),
      signal: controller.signal,
    });

    const data = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      usageMetadata?: {
        promptTokenCount?: number;
        candidatesTokenCount?: number;
        totalTokenCount?: number;
      };
      error?: { message?: string };
    };

    if (!res.ok) {
      const status = res.status >= 400 && res.status < 600 ? res.status : 502;
      throw new AppError(
        'AI_PROVIDER_ERROR',
        data.error?.message ?? `Gemini request failed (${res.status}).`,
        status
      );
    }

    const content = data.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!content) {
      throw new AppError('AI_PROVIDER_ERROR', 'Gemini returned an empty response.', 502);
    }

    return {
      provider: 'gemini',
      model: env.GEMINI_MODEL,
      promptVersion: PROMPT_VERSION,
      output: parseJsonSafe(content),
      tokenUsage: {
        promptTokens: data.usageMetadata?.promptTokenCount ?? null,
        completionTokens: data.usageMetadata?.candidatesTokenCount ?? null,
        totalTokens: data.usageMetadata?.totalTokenCount ?? null,
      },
    };
  } finally {
    clearTimeout(timer);
  }
}

function buildLocalDevTemplate(input: AIWorkflowInput): Record<string, unknown> {
  const brand = input.brand?.brandName || 'Your Brand';
  const topic = input.prompt.trim();
  const cta = input.brand?.defaultCallToAction || 'Send us a message to learn more.';
  const notice =
    'LOCAL DEVELOPMENT TEMPLATE — Configure GEMINI_API_KEY for live AI output.';

  const localizedPrefix: Record<ContentLanguage, string> = {
    en: '',
    hi: '[हिंदी टेम्पलेट] ',
    bn: '[বাংলা টেমপ্লেট] ',
  };
  const prefix = localizedPrefix[input.language];

  switch (input.workflow) {
    case 'caption':
      return {
        _devNotice: notice,
        variants: Array.from({ length: Math.min(input.count, 3) }, (_, i) => ({
          hook: `${prefix}${brand} • Draft angle ${i + 1}`,
          caption: `${prefix}${topic}\n\nCrafted as an editable starter draft for ${brand}. Replace details with verified offers and facts before scheduling.`,
          cta,
          hashtags: ['#socialmedia', '#contentdraft', '#smallbusiness'],
          platformTip:
            input.platform === 'instagram'
              ? 'Attach a square (1:1) or portrait (4:5) image before scheduling on Instagram.'
              : 'Review tone and links before publishing to your Page.',
        })),
      };
    case 'hashtags':
      return {
        _devNotice: notice,
        primary: ['#socialmedia', '#digitalmarketing', '#brandstory'],
        niche: ['#contentstrategy', '#audiencegrowth', '#creatorlife'],
        community: ['#smallbiz', '#behindthescenes', '#communityfirst'],
        notes: 'Starter hashtag groups — edit to match your exact product and city.',
      };
    case 'content_plan':
      return {
        _devNotice: notice,
        summary: `${input.calendarDays}-day starter plan for "${topic}".`,
        items: Array.from({ length: Math.min(input.calendarDays, 7) }, (_, i) => ({
          day: i + 1,
          pillar: ['Education', 'Product Highlight', 'Proof', 'Behind the Scenes'][i % 4],
          platform: input.platform,
          format: i % 3 === 0 ? 'image' : i % 3 === 1 ? 'carousel' : 'reel',
          topic: `${prefix}Day ${i + 1}: ${topic}`,
          captionDraft: `${prefix}Draft post concept ${i + 1} for ${brand}: ${topic}.`,
          hashtags: ['#contentcalendar', '#socialdraft'],
          bestTimeNote: 'Review your audience insights after connecting Meta to refine timing.',
        })),
      };
    case 'strategy':
      return {
        _devNotice: notice,
        objective: `Clarify positioning and publish consistently around: ${topic}`,
        audienceInsight: input.brand?.targetAudience || 'Define your target audience in Brand Profile.',
        contentPillars: [
          { name: 'Education', purpose: 'Teach practical tips your audience saves', ratio: '40%' },
          { name: 'Offer / Product', purpose: 'Show real outcomes and use cases', ratio: '35%' },
          { name: 'Trust / Story', purpose: 'Share human moments and process', ratio: '25%' },
        ],
        cadence: '3–4 scheduled posts per week per connected platform.',
        experiments: ['Test hook question vs direct benefit', 'Compare single image vs carousel'],
        avoid: input.brand?.prohibitedClaims ?? [],
      };
    case 'creative':
      return {
        _devNotice: notice,
        concepts: [
          {
            title: `${brand} visual spotlight`,
            format: 'image',
            hook: topic,
            scriptOrLayout: 'Clean focal product frame, short headline overlay, subtle brand mark.',
            imagePrompt: `Minimal editorial product photograph representing "${topic}", natural studio light, clean neutral background, no text overlays.`,
            captionIdea: `${prefix}${topic} — ${cta}`,
          },
        ],
      };
    case 'analytics_insights':
      return {
        _devNotice: notice,
        summary: 'No live AI provider is configured. Review the real snapshot metrics directly on the Analytics page.',
        observations: ['Only synced Meta snapshot values are treated as real data; missing values remain null.'],
        missingDataNotes: ['Configure GEMINI_API_KEY to enable automated interpretation.'],
        recommendations: ['Sync insights after publishing and compare posts with verified reach.'],
      };
    case 'engagement_reply':
      return {
        _devNotice: notice,
        replies: [
          {
            tone: 'Warm & helpful',
            text: `${prefix}Thanks so much for reaching out to ${brand}! Please let us know how we can help.`,
            needsEscalation: false,
          },
        ],
      };
  }
}

export function resolvePreferredProvider(): 'gemini' | null {
  return isGeminiConfigured(getEnv()) ? 'gemini' : null;
}

export async function runAIWorkflow(input: AIWorkflowInput): Promise<AIGenerationResult> {
  const env = getEnv();
  const start = Date.now();
  const provider = resolvePreferredProvider();

  if (!provider) {
    if (input.allowDevTemplate && env.ALLOW_AI_DEV_TEMPLATES) {
      return {
        provider: 'local-template',
        model: 'template-v1',
        promptVersion: PROMPT_VERSION,
        output: buildLocalDevTemplate(input),
        tokenUsage: { promptTokens: null, completionTokens: null, totalTokens: null },
        latencyMs: Date.now() - start,
        isDevelopmentTemplate: true,
      };
    }

    throw new IntegrationNotConfiguredError(
      'ai_provider',
      'No live AI provider is configured. Add GEMINI_API_KEY to your environment.',
      { devTemplatesAllowed: env.ALLOW_AI_DEV_TEMPLATES }
    );
  }

  const { system, user } = buildPrompts(input);
  const res = await callGemini(system, user, env.AI_REQUEST_TIMEOUT_MS);

  return {
    ...res,
    latencyMs: Date.now() - start,
    isDevelopmentTemplate: false,
  };
}

const ASPECT_RATIO_LABELS: Record<'1:1' | '4:5' | '16:9' | '9:16', string> = {
  '1:1': 'square 1:1 composition',
  '4:5': 'vertical portrait 4:5 composition for social feed',
  '16:9': 'wide landscape 16:9 composition',
  '9:16': 'vertical 9:16 story/reel composition',
};

export async function draftImagePrompt(params: {
  topic: string;
  platform: 'facebook' | 'instagram' | 'both';
  aspectRatio?: '1:1' | '4:5' | '16:9' | '9:16';
  tone?: string;
  brand?: BrandContext;
}): Promise<{ imagePrompt: string; model: string }> {
  const env = getEnv();
  if (!isGeminiConfigured(env)) {
    throw new IntegrationNotConfiguredError(
      'ai_provider',
      'No live AI provider is configured. Add GEMINI_API_KEY to your environment.'
    );
  }

  const ratioDesc = ASPECT_RATIO_LABELS[params.aspectRatio ?? '1:1'];
  const system = [
    'You are an expert art director writing image generation prompts for social media visuals.',
    'Return ONLY valid JSON: {"imagePrompt":"..."} with no markdown fences.',
    'Describe subject, scene, lighting, color palette, style, mood, and composition in 1-3 crisp sentences.',
    'Avoid asking the image model to render long text overlays or fake logos.',
    'Brand Profile:',
    buildBrandBlock(params.brand),
  ].join('\n');

  const user = [
    `Topic: ${params.topic}`,
    `Platform: ${params.platform}`,
    `Composition: ${ratioDesc}`,
    params.tone ? `Mood/Tone: ${params.tone}` : '',
    'Write a vivid, ready-to-use image prompt matching this topic.',
  ]
    .filter(Boolean)
    .join('\n');

  const res = await callGemini(system, user, env.AI_REQUEST_TIMEOUT_MS);
  const promptText =
    typeof res.output.imagePrompt === 'string' && res.output.imagePrompt.trim().length > 0
      ? res.output.imagePrompt.trim()
      : params.topic.trim();

  return { imagePrompt: promptText, model: res.model };
}

export async function generateGeminiImage(params: {
  prompt: string;
  aspectRatio?: '1:1' | '4:5' | '16:9' | '9:16';
}): Promise<{
  buffer: Buffer;
  mimeType: string;
  model: string;
  promptUsed: string;
}> {
  const env = getEnv();
  if (!isGeminiConfigured(env)) {
    throw new IntegrationNotConfiguredError(
      'ai_image',
      'AI image generation requires GEMINI_API_KEY.'
    );
  }

  const ratio = params.aspectRatio ?? '1:1';
  const promptUsed = params.prompt.trim();
  const fullPrompt = `${promptUsed}\n\nFraming: ${ASPECT_RATIO_LABELS[ratio]}.`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Math.max(env.AI_REQUEST_TIMEOUT_MS, 60000));

  try {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(env.GEMINI_IMAGE_MODEL)}:generateContent?key=${encodeURIComponent(env.GEMINI_API_KEY!)}`;
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: fullPrompt }] }],
        generationConfig: {
          responseModalities: ['IMAGE'],
        },
      }),
      signal: controller.signal,
    });

    const data = (await res.json()) as {
      candidates?: Array<{
        content?: {
          parts?: Array<{
            inlineData?: { mimeType?: string; data?: string };
            text?: string;
          }>;
        };
      }>;
      error?: { code?: number; status?: string; message?: string };
    };

    if (!res.ok) {
      if (res.status === 429 || data.error?.status === 'RESOURCE_EXHAUSTED') {
        throw new AppError(
          'AI_IMAGE_QUOTA_EXCEEDED',
          `Gemini image generation (${env.GEMINI_IMAGE_MODEL}) hit quota/billing limit. Enable billing in Google AI Studio for image generation, or copy the generated image prompt to use in another tool.`,
          429
        );
      }
      const status = res.status >= 400 && res.status < 600 ? res.status : 502;
      throw new AppError(
        'AI_IMAGE_ERROR',
        data.error?.message ?? `Gemini image generation failed (${res.status}).`,
        status
      );
    }

    const parts = data.candidates?.[0]?.content?.parts ?? [];
    const imagePart = parts.find((p) => p.inlineData?.data);
    const b64 = imagePart?.inlineData?.data;
    if (!b64) {
      throw new AppError(
        'AI_IMAGE_ERROR',
        'Gemini did not return image data. Try tweaking your image prompt and retrying.',
        502
      );
    }

    const rawMime = imagePart?.inlineData?.mimeType?.toLowerCase() ?? 'image/png';
    const mimeType =
      rawMime === 'image/jpeg' || rawMime === 'image/webp' || rawMime === 'image/png'
        ? rawMime
        : 'image/png';

    return {
      buffer: Buffer.from(b64, 'base64'),
      mimeType,
      model: env.GEMINI_IMAGE_MODEL,
      promptUsed,
    };
  } finally {
    clearTimeout(timer);
  }
}
