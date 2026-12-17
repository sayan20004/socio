'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Copy, Download, Hash, History, Image as ImageIcon, PenSquare, Plus, Save, Sparkles, Trash2, Wand2 } from 'lucide-react';
import type { AIWorkflowType, ContentLanguage } from '@social-ai/types';
import { useWorkspace } from '@/components/workspace-context';
import {
  Alert,
  Badge,
  Button,
  Card,
  Input,
  Label,
  PageHeader,
  Select,
  Textarea,
} from '@/components/ui/primitives';
import { formatDateInTz } from '@/lib/utils';

const WORKFLOWS: Array<{ value: AIWorkflowType; label: string; desc: string }> = [
  { value: 'caption', label: 'Captions', desc: 'Editable hooks, captions, CTAs, and hashtags' },
  { value: 'hashtags', label: 'Hashtag Suggestions', desc: 'Primary, niche, and community sets' },
  { value: 'content_plan', label: 'Content Calendar Plan', desc: 'Weekly or monthly structured plan' },
  { value: 'strategy', label: 'Strategy', desc: 'Content pillars, cadence, and experiments' },
  { value: 'creative', label: 'Creative & Reel Scripts', desc: 'Scripts, concepts, and image prompts' },
  { value: 'analytics_insights', label: 'Analytics Insights', desc: 'Interpret real synced Meta snapshots' },
  { value: 'engagement_reply', label: 'Reply Suggestions', desc: 'Drafts requiring human approval' },
];

interface GenerationRecord {
  id: string;
  workflow: string;
  provider: string;
  model: string;
  promptVersion: string;
  language: string;
  platform: string;
  inputPrompt: string;
  output: Record<string, unknown>;
  isDevelopmentTemplate: boolean;
  createdAt: string;
}

interface HashtagSetItem {
  id: string;
  name: string;
  category: string | null;
  hashtags: string[];
}

interface GeneratedImageAsset {
  id: string;
  url: string;
  originalName: string;
  model: string;
}

type AspectRatio = '1:1' | '4:5' | '16:9' | '9:16';

export default function AIStudioPage() {
  const router = useRouter();
  const { activeWorkspace, system } = useWorkspace();

  const [tab, setTab] = useState<'studio' | 'brand' | 'hashtags' | 'history'>('studio');

  // Studio form
  const [workflow, setWorkflow] = useState<AIWorkflowType>('caption');
  const [prompt, setPrompt] = useState('');
  const [platform, setPlatform] = useState<'facebook' | 'instagram' | 'both'>('both');
  const [language, setLanguage] = useState<ContentLanguage>('en');
  const [tone, setTone] = useState('');
  const [count, setCount] = useState(3);
  const [calendarDays, setCalendarDays] = useState(7);
  const [generateImage, setGenerateImage] = useState(false);
  const [imagePrompt, setImagePrompt] = useState('');
  const [aspectRatio, setAspectRatio] = useState<AspectRatio>('1:1');
  const [draftingPrompt, setDraftingPrompt] = useState(false);
  const [generatingImage, setGeneratingImage] = useState(false);
  const [generatedImage, setGeneratedImage] = useState<GeneratedImageAsset | null>(null);
  const [imageError, setImageError] = useState<string | null>(null);
  const [promptCopied, setPromptCopied] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [allowDevTemplate, setAllowDevTemplate] = useState(false);

  const [result, setResult] = useState<GenerationRecord | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Brand Profile
  const [brandName, setBrandName] = useState('');
  const [businessDescription, setBusinessDescription] = useState('');
  const [targetAudience, setTargetAudience] = useState('');
  const [writingTone, setWritingTone] = useState('Friendly, clear, and trustworthy');
  const [productsServices, setProductsServices] = useState('');
  const [goalsText, setGoalsText] = useState('');
  const [prohibitedText, setProhibitedText] = useState('');
  const [defaultCta, setDefaultCta] = useState('');
  const [brandSaving, setBrandSaving] = useState(false);
  const [brandNotice, setBrandNotice] = useState<string | null>(null);

  // Hashtag sets & history
  const [hashtagSets, setHashtagSets] = useState<HashtagSetItem[]>([]);
  const [newSetName, setNewSetName] = useState('');
  const [newSetTags, setNewSetTags] = useState('');
  const [history, setHistory] = useState<GenerationRecord[]>([]);

  const loadData = useCallback(async () => {
    const [bRes, hRes, gRes] = await Promise.all([
      fetch('/api/brand-profile'),
      fetch('/api/ai/hashtag-sets'),
      fetch('/api/ai/generations'),
    ]);
    if (bRes.ok) {
      const json = await bRes.json();
      const b = json.brandProfile;
      if (b) {
        setBrandName(b.brandName ?? '');
        setBusinessDescription(b.businessDescription ?? '');
        setTargetAudience(b.targetAudience ?? '');
        setWritingTone(b.writingTone ?? '');
        setProductsServices(b.productsServices ?? '');
        setGoalsText((b.goals ?? []).join('\n'));
        setProhibitedText((b.prohibitedClaims ?? []).join('\n'));
        setDefaultCta(b.defaultCallToAction ?? '');
      }
    }
    if (hRes.ok) {
      const json = await hRes.json();
      setHashtagSets(json.hashtagSets ?? []);
    }
    if (gRes.ok) {
      const json = await gRes.json();
      setHistory(json.generations ?? []);
    }
  }, []);

  useEffect(() => {
    if (activeWorkspace?.id) void loadData();
  }, [activeWorkspace?.id, loadData]);

  const handleGenerate = async (e: React.FormEvent, useTemplate = false) => {
    e.preventDefault();
    setError(null);
    setImageError(null);
    setGenerating(true);
    try {
      const res = await fetch('/api/ai/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          workflow,
          prompt,
          platform,
          language,
          tone: tone.trim() || undefined,
          count,
          calendarDays,
          generateImage,
          imagePrompt: imagePrompt.trim() || undefined,
          aspectRatio,
          allowDevTemplate: useTemplate || allowDevTemplate,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error?.message ?? 'AI generation failed.');
        return;
      }
      setResult(data.generation);
      setHistory((prev) => [data.generation, ...prev]);
      if (data.imagePromptUsed) setImagePrompt(data.imagePromptUsed);
      if (data.generatedAsset) setGeneratedImage(data.generatedAsset);
      if (data.imageError) setImageError(data.imageError);
    } catch {
      setError('Unable to reach AI endpoint.');
    } finally {
      setGenerating(false);
    }
  };

  const handleDraftImagePrompt = async () => {
    const topic = prompt.trim() || imagePrompt.trim();
    if (topic.length < 3) {
      setImageError('Enter a brief / topic first (at least 3 characters).');
      return;
    }
    setImageError(null);
    setDraftingPrompt(true);
    try {
      const res = await fetch('/api/ai/image', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'draft_prompt',
          topic,
          platform,
          aspectRatio,
          tone: tone.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setImageError(data.error?.message ?? 'Could not draft image prompt.');
        return;
      }
      if (data.imagePrompt) setImagePrompt(data.imagePrompt);
    } catch {
      setImageError('Unable to reach AI image endpoint.');
    } finally {
      setDraftingPrompt(false);
    }
  };

  const handleGenerateImage = async () => {
    const topic = prompt.trim() || imagePrompt.trim();
    if (topic.length < 3) {
      setImageError('Enter a topic or image prompt first (at least 3 characters).');
      return;
    }
    setImageError(null);
    setGeneratingImage(true);
    try {
      const res = await fetch('/api/ai/image', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'generate',
          topic,
          imagePrompt: imagePrompt.trim() || undefined,
          platform,
          aspectRatio,
          tone: tone.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (data.promptUsed) setImagePrompt(data.promptUsed);
      if (!res.ok) {
        setImageError(data.error?.message ?? 'Image generation failed.');
        return;
      }
      if (data.asset) {
        setGeneratedImage(data.asset);
        if (data.promptUsed) setImagePrompt(data.promptUsed);
      }
    } catch {
      setImageError('Unable to reach AI image endpoint.');
    } finally {
      setGeneratingImage(false);
    }
  };

  const handleCopyPrompt = async () => {
    if (!imagePrompt.trim()) return;
    await navigator.clipboard.writeText(imagePrompt.trim());
    setPromptCopied(true);
    setTimeout(() => setPromptCopied(false), 1800);
  };

  const handleSaveBrand = async (e: React.FormEvent) => {
    e.preventDefault();
    setBrandSaving(true);
    setBrandNotice(null);
    try {
      const res = await fetch('/api/brand-profile', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          brandName,
          businessDescription,
          targetAudience,
          writingTone,
          productsServices,
          goals: goalsText.split('\n').map((s) => s.trim()).filter(Boolean),
          prohibitedClaims: prohibitedText.split('\n').map((s) => s.trim()).filter(Boolean),
          defaultCallToAction: defaultCta,
          preferredLanguages: ['en', 'hi', 'bn'],
        }),
      });
      if (res.ok) setBrandNotice('Brand profile saved and injected into future AI prompts.');
    } finally {
      setBrandSaving(false);
    }
  };

  const handleCreateSet = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch('/api/ai/hashtag-sets', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: newSetName,
        hashtags: newSetTags.split(/[\s,]+/).filter(Boolean),
      }),
    });
    if (res.ok) {
      const json = await res.json();
      setHashtagSets((prev) => [json.hashtagSet, ...prev]);
      setNewSetName('');
      setNewSetTags('');
    }
  };

  const handleDeleteSet = async (id: string) => {
    const res = await fetch(`/api/ai/hashtag-sets?id=${id}`, { method: 'DELETE' });
    if (res.ok) setHashtagSets((prev) => prev.filter((s) => s.id !== id));
  };

  const sendToComposer = (captionText: string, tags?: string[], mediaId?: string) => {
    const params = new URLSearchParams();
    if (captionText) params.set('caption', captionText);
    if (tags?.length) params.set('hashtags', tags.join(' '));
    const attachedId = mediaId ?? generatedImage?.id;
    if (attachedId) params.set('mediaId', attachedId);
    router.push(`/posts/new?${params.toString()}`);
  };

  return (
    <div>
      <PageHeader
        title="AI Content Studio"
        description="Structured multilingual workflows in English, Hindi, and Bengali. Human review is always required before publishing."
        actions={
          <div className="inline-flex rounded-lg border border-line bg-white p-0.5 text-xs">
            {[
              { id: 'studio', label: 'Studio', icon: Sparkles },
              { id: 'brand', label: 'Brand Profile', icon: Save },
              { id: 'hashtags', label: 'Hashtag Sets', icon: Hash },
              { id: 'history', label: 'History', icon: History },
            ].map((t) => {
              const Icon = t.icon;
              return (
                <button
                  key={t.id}
                  onClick={() => setTab(t.id as typeof tab)}
                  className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 font-medium transition-colors ${
                    tab === t.id ? 'bg-brand-50 text-brand-700' : 'text-muted hover:text-ink'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {t.label}
                </button>
              );
            })}
          </div>
        }
      />

      {!system?.ai.liveAvailable && (
        <Alert tone="warning" title="No live AI provider key configured" className="mb-5">
          Add <code>GEMINI_API_KEY</code> in your environment for live AI generation.{' '}
          {system?.ai.devTemplatesAllowed &&
            'You can explicitly use clearly labeled local development templates below to preview the workflow.'}
        </Alert>
      )}

      {tab === 'studio' && (
        <div className="grid gap-6 lg:grid-cols-12">
          <Card className="p-5 lg:col-span-5">
            <form onSubmit={(e) => void handleGenerate(e, false)} className="space-y-4">
              <div>
                <Label htmlFor="ai-workflow">Workflow</Label>
                <Select
                  id="ai-workflow"
                  value={workflow}
                  onChange={(e) => setWorkflow(e.target.value as AIWorkflowType)}
                >
                  {WORKFLOWS.map((w) => (
                    <option key={w.value} value={w.value}>
                      {w.label} — {w.desc}
                    </option>
                  ))}
                </Select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label htmlFor="ai-platform">Platform</Label>
                  <Select
                    id="ai-platform"
                    value={platform}
                    onChange={(e) => setPlatform(e.target.value as typeof platform)}
                  >
                    <option value="both">Facebook & Instagram</option>
                    <option value="facebook">Facebook Page</option>
                    <option value="instagram">Instagram Pro</option>
                  </Select>
                </div>
                <div>
                  <Label htmlFor="ai-lang">Language</Label>
                  <Select
                    id="ai-lang"
                    value={language}
                    onChange={(e) => setLanguage(e.target.value as ContentLanguage)}
                  >
                    <option value="en">English</option>
                    <option value="hi">Hindi (हिंदी)</option>
                    <option value="bn">Bengali (বাংলা)</option>
                  </Select>
                </div>
              </div>

              <div>
                <Label htmlFor="ai-prompt">Brief / topic</Label>
                <Textarea
                  id="ai-prompt"
                  rows={4}
                  required
                  placeholder="Describe your product offer, announcement, audience, or question..."
                  value={prompt}
                  onChange={(e) => setPrompt(e.target.value)}
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label htmlFor="ai-tone">Tone override (optional)</Label>
                  <Input
                    id="ai-tone"
                    placeholder="e.g., Warm, witty"
                    value={tone}
                    onChange={(e) => setTone(e.target.value)}
                  />
                </div>
                {workflow === 'content_plan' ? (
                  <div>
                    <Label htmlFor="ai-days">Calendar days</Label>
                    <Input
                      id="ai-days"
                      type="number"
                      min={3}
                      max={30}
                      value={calendarDays}
                      onChange={(e) => setCalendarDays(Number(e.target.value))}
                    />
                  </div>
                ) : (
                  <div>
                    <Label htmlFor="ai-count">Variants</Label>
                    <Input
                      id="ai-count"
                      type="number"
                      min={1}
                      max={10}
                      value={count}
                      onChange={(e) => setCount(Number(e.target.value))}
                    />
                  </div>
                )}
              </div>

              <div className="rounded-xl border border-line bg-slate-50/70 p-3.5 space-y-3">
                <label className="flex items-center gap-2 text-xs font-medium text-ink cursor-pointer">
                  <input
                    type="checkbox"
                    checked={generateImage}
                    onChange={(e) => setGenerateImage(e.target.checked)}
                    className="rounded border-slate-300 text-brand-600"
                  />
                  Also generate a matching image with Gemini
                </label>

                {generateImage && (
                  <div className="space-y-3 pt-1">
                    <div>
                      <Label htmlFor="ai-aspect">Image aspect ratio</Label>
                      <Select
                        id="ai-aspect"
                        value={aspectRatio}
                        onChange={(e) => setAspectRatio(e.target.value as AspectRatio)}
                      >
                        <option value="1:1">1:1 — Square (FB / IG)</option>
                        <option value="4:5">4:5 — Portrait (IG feed)</option>
                        <option value="16:9">16:9 — Landscape</option>
                        <option value="9:16">9:16 — Vertical (Story / Reel)</option>
                      </Select>
                    </div>
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <Label htmlFor="ai-img-prompt" className="mb-0">
                          Image prompt (optional — tweak anytime)
                        </Label>
                        <button
                          type="button"
                          onClick={() => void handleDraftImagePrompt()}
                          disabled={draftingPrompt}
                          className="text-[11px] font-medium text-brand-600 hover:underline disabled:opacity-50"
                        >
                          {draftingPrompt ? 'Drafting...' : 'Draft from topic'}
                        </button>
                      </div>
                      <Textarea
                        id="ai-img-prompt"
                        rows={2}
                        placeholder="Leave blank to auto-craft from your topic, or write/tweak your exact visual prompt..."
                        value={imagePrompt}
                        onChange={(e) => setImagePrompt(e.target.value)}
                      />
                    </div>
                  </div>
                )}
              </div>

              {error && <Alert tone="danger">{error}</Alert>}

              <div className="flex flex-col gap-2 pt-1">
                <Button type="submit" loading={generating} className="w-full">
                  <Sparkles className="h-4 w-4" />
                  Generate with Live AI
                </Button>
                {!system?.ai.liveAvailable && system?.ai.devTemplatesAllowed && (
                  <Button
                    type="button"
                    variant="outline"
                    loading={generating}
                    onClick={(e) => {
                      setAllowDevTemplate(true);
                      void handleGenerate(e as unknown as React.FormEvent, true);
                    }}
                  >
                    Preview Local Dev Template (Not Live AI)
                  </Button>
                )}
              </div>
            </form>
          </Card>

          <div className="space-y-6 lg:col-span-7">
            <Card className="p-5">
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-sm font-semibold text-ink">Generated Output</h2>
                {result && (
                  <div className="flex items-center gap-2">
                    <Badge tone={result.isDevelopmentTemplate ? 'warning' : 'success'}>
                      {result.isDevelopmentTemplate ? 'Local Dev Template' : `${result.provider} • ${result.model}`}
                    </Badge>
                    <span className="text-[10px] text-muted">{result.promptVersion}</span>
                  </div>
                )}
              </div>

              {!result ? (
                <p className="py-12 text-center text-xs text-muted">
                  Choose a workflow and enter a brief on the left. Results are editable and saved to
                  generation history.
                </p>
              ) : (
                <div className="space-y-4">
                  {Array.isArray(result.output.variants) ? (
                    (result.output.variants as Array<{ hook?: string; caption?: string; cta?: string; hashtags?: string[]; platformTip?: string }>).map(
                      (v, i) => (
                        <div key={i} className="rounded-xl border border-line bg-slate-50/70 p-4 space-y-2">
                          {v.hook && <p className="text-xs font-semibold text-brand-700">{v.hook}</p>}
                          <p className="text-sm text-ink whitespace-pre-wrap">{v.caption}</p>
                          {v.cta && <p className="text-xs text-slate-600 italic">CTA: {v.cta}</p>}
                          {v.hashtags?.length ? (
                            <p className="text-xs text-brand-600">{v.hashtags.join(' ')}</p>
                          ) : null}
                          <div className="pt-1">
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() =>
                                sendToComposer(
                                  [v.caption, v.cta].filter(Boolean).join('\n\n'),
                                  v.hashtags
                                )
                              }
                            >
                              <PenSquare className="h-3.5 w-3.5" />
                              {generatedImage ? 'Send with Image to Composer' : 'Send to Composer'}
                            </Button>
                          </div>
                        </div>
                      )
                    )
                  ) : (
                    <pre className="max-h-[420px] overflow-auto rounded-xl border border-line bg-slate-50 p-4 text-xs text-slate-800 whitespace-pre-wrap">
                      {JSON.stringify(result.output, null, 2)}
                    </pre>
                  )}
                </div>
              )}
            </Card>

            <Card className="p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <ImageIcon className="h-4 w-4 text-brand-600" />
                  <h2 className="text-sm font-semibold text-ink">AI Image Generator</h2>
                </div>
                {generatedImage && (
                  <Badge tone="success">{generatedImage.model} • Saved to Media Library</Badge>
                )}
              </div>

              <div className="space-y-3">
                <div className="grid gap-3 sm:grid-cols-3">
                  <div className="sm:col-span-2">
                    <Label htmlFor="studio-img-prompt">Image prompt (editable — tweak anytime)</Label>
                    <Textarea
                      id="studio-img-prompt"
                      rows={3}
                      placeholder="Click 'Draft Prompt from Topic' to auto-write a detailed prompt from your brief, or type your own..."
                      value={imagePrompt}
                      onChange={(e) => setImagePrompt(e.target.value)}
                    />
                  </div>
                  <div>
                    <Label htmlFor="studio-img-ratio">Aspect ratio</Label>
                    <Select
                      id="studio-img-ratio"
                      value={aspectRatio}
                      onChange={(e) => setAspectRatio(e.target.value as AspectRatio)}
                    >
                      <option value="1:1">1:1 Square</option>
                      <option value="4:5">4:5 Portrait</option>
                      <option value="16:9">16:9 Landscape</option>
                      <option value="9:16">9:16 Story/Reel</option>
                    </Select>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    loading={draftingPrompt}
                    onClick={() => void handleDraftImagePrompt()}
                  >
                    <Wand2 className="h-3.5 w-3.5" />
                    Draft Prompt from Topic
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    loading={generatingImage}
                    onClick={() => void handleGenerateImage()}
                  >
                    <ImageIcon className="h-3.5 w-3.5" />
                    {generatedImage ? 'Regenerate Image' : 'Generate Image'}
                  </Button>
                  {imagePrompt.trim() && (
                    <Button type="button" size="sm" variant="ghost" onClick={() => void handleCopyPrompt()}>
                      <Copy className="h-3.5 w-3.5" />
                      {promptCopied ? 'Copied!' : 'Copy Prompt'}
                    </Button>
                  )}
                </div>

                {imageError && <Alert tone="warning">{imageError}</Alert>}

                {generatedImage && (
                  <div className="rounded-xl border border-line bg-slate-50/70 p-3 space-y-3">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={generatedImage.url}
                      alt={imagePrompt || 'AI generated visual'}
                      className="max-h-96 w-full rounded-lg object-contain bg-white"
                    />
                    <div className="flex flex-wrap items-center gap-2">
                      <a
                        href={generatedImage.url}
                        download={generatedImage.originalName}
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-line bg-white px-3 text-xs font-medium text-ink hover:bg-slate-50"
                      >
                        <Download className="h-3.5 w-3.5" /> Download
                      </a>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => sendToComposer('', undefined, generatedImage.id)}
                      >
                        <PenSquare className="h-3.5 w-3.5" /> Use in Composer
                      </Button>
                    </div>
                  </div>
                )}
              </div>
            </Card>
          </div>
        </div>
      )}

      {tab === 'brand' && (
        <Card className="max-w-3xl p-6">
          <form onSubmit={handleSaveBrand} className="space-y-4">
            {brandNotice && <Alert tone="success">{brandNotice}</Alert>}
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <Label htmlFor="bp-name">Brand name</Label>
                <Input id="bp-name" value={brandName} onChange={(e) => setBrandName(e.target.value)} />
              </div>
              <div>
                <Label htmlFor="bp-tone">Writing tone</Label>
                <Input id="bp-tone" value={writingTone} onChange={(e) => setWritingTone(e.target.value)} />
              </div>
            </div>
            <div>
              <Label htmlFor="bp-desc">Business description</Label>
              <Textarea
                id="bp-desc"
                rows={3}
                value={businessDescription}
                onChange={(e) => setBusinessDescription(e.target.value)}
              />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <Label htmlFor="bp-aud">Target audience</Label>
                <Textarea
                  id="bp-aud"
                  rows={3}
                  value={targetAudience}
                  onChange={(e) => setTargetAudience(e.target.value)}
                />
              </div>
              <div>
                <Label htmlFor="bp-prod">Products & services</Label>
                <Textarea
                  id="bp-prod"
                  rows={3}
                  value={productsServices}
                  onChange={(e) => setProductsServices(e.target.value)}
                />
              </div>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <Label htmlFor="bp-goals">Goals (one per line)</Label>
                <Textarea
                  id="bp-goals"
                  rows={3}
                  value={goalsText}
                  onChange={(e) => setGoalsText(e.target.value)}
                />
              </div>
              <div>
                <Label htmlFor="bp-prohib">Prohibited claims (one per line)</Label>
                <Textarea
                  id="bp-prohib"
                  rows={3}
                  placeholder="e.g., Guaranteed 10x ROI"
                  value={prohibitedText}
                  onChange={(e) => setProhibitedText(e.target.value)}
                />
              </div>
            </div>
            <div>
              <Label htmlFor="bp-cta">Default call to action</Label>
              <Input
                id="bp-cta"
                placeholder="e.g., Message us on WhatsApp or visit our store."
                value={defaultCta}
                onChange={(e) => setDefaultCta(e.target.value)}
              />
            </div>
            <Button type="submit" loading={brandSaving}>
              <Save className="h-4 w-4" /> Save Brand Profile
            </Button>
          </form>
        </Card>
      )}

      {tab === 'hashtags' && (
        <div className="grid gap-6 lg:grid-cols-12">
          <Card className="p-5 lg:col-span-4">
            <h2 className="text-sm font-semibold text-ink mb-3">Create Hashtag Set</h2>
            <form onSubmit={handleCreateSet} className="space-y-3">
              <div>
                <Label htmlFor="hs-name">Set name</Label>
                <Input
                  id="hs-name"
                  required
                  value={newSetName}
                  onChange={(e) => setNewSetName(e.target.value)}
                  placeholder="e.g., Festive Offers"
                />
              </div>
              <div>
                <Label htmlFor="hs-tags">Hashtags</Label>
                <Textarea
                  id="hs-tags"
                  rows={3}
                  required
                  value={newSetTags}
                  onChange={(e) => setNewSetTags(e.target.value)}
                  placeholder="#festive #sale #localbusiness"
                />
              </div>
              <Button type="submit" size="sm">
                <Plus className="h-3.5 w-3.5" /> Save Set
              </Button>
            </form>
          </Card>

          <div className="space-y-3 lg:col-span-8">
            {hashtagSets.length === 0 ? (
              <Card className="p-8 text-center text-xs text-muted">No reusable hashtag sets yet.</Card>
            ) : (
              hashtagSets.map((s) => (
                <Card key={s.id} className="p-4 flex items-start justify-between gap-4">
                  <div>
                    <h3 className="text-sm font-semibold text-ink">{s.name}</h3>
                    <p className="mt-1 text-xs text-brand-700">{s.hashtags.join(' ')}</p>
                  </div>
                  <div className="flex gap-1.5">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => sendToComposer('', s.hashtags)}
                    >
                      Use
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => void handleDeleteSet(s.id)}>
                      <Trash2 className="h-3.5 w-3.5 text-rose-600" />
                    </Button>
                  </div>
                </Card>
              ))
            )}
          </div>
        </div>
      )}

      {tab === 'history' && (
        <div className="space-y-3">
          {history.length === 0 ? (
            <Card className="p-8 text-center text-xs text-muted">No AI generation history yet.</Card>
          ) : (
            history.map((g) => (
              <Card key={g.id} className="p-4">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                  <div className="flex items-center gap-2">
                    <Badge tone="brand">{g.workflow.replace(/_/g, ' ')}</Badge>
                    <Badge tone={g.isDevelopmentTemplate ? 'warning' : 'success'}>
                      {g.isDevelopmentTemplate ? 'Dev template' : g.provider}
                    </Badge>
                    <span className="text-xs uppercase text-muted">{g.language}</span>
                  </div>
                  <span className="text-xs text-muted">
                    {formatDateInTz(g.createdAt, activeWorkspace?.timezone)}
                  </span>
                </div>
                <p className="text-xs font-medium text-ink">{g.inputPrompt}</p>
              </Card>
            ))
          )}
        </div>
      )}
    </div>
  );
}
