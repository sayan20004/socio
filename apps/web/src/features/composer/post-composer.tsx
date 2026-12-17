'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  AlertTriangle,
  CalendarClock,
  Check,
  Copy,
  Image as ImageIcon,
  Send,
  ShieldCheck,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useWorkspace } from '@/components/workspace-context';
import { PlatformPill } from '@/components/brand/logo';
import {
  Alert,
  Badge,
  Button,
  Card,
  Input,
  Label,
  LoadingBlock,
  Modal,
  PageHeader,
  Select,
  Textarea,
} from '@/components/ui/primitives';
import {
  COMMON_TIMEZONES,
  formatBytes,
  getStatusMeta,
  toLocalDateTimeInput,
} from '@/lib/utils';

interface AccountItem {
  id: string;
  provider: 'facebook' | 'instagram';
  accountName: string;
  username: string | null;
  status: string;
  capabilities: {
    supportsTextOnly: boolean;
    maxCaptionLength: number;
    maxHashtags: number;
  };
}

interface MediaItem {
  id: string;
  originalName: string;
  mediaType: 'image' | 'video';
  mimeType: string;
  sizeBytes: number;
  url: string;
}

interface TargetState {
  socialAccountId: string;
  captionOverride: string;
}

export function PostComposer({ postId }: { postId?: string }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { activeWorkspace } = useWorkspace();

  const [loading, setLoading] = useState(Boolean(postId));
  const [currentPostId, setCurrentPostId] = useState<string | null>(postId ?? null);
  const [overallStatus, setOverallStatus] = useState('draft');
  const [approvalStatus, setApprovalStatus] = useState('not_required');

  const [title, setTitle] = useState('');
  const [caption, setCaption] = useState('');
  const [hashtagsText, setHashtagsText] = useState('');
  const [campaign, setCampaign] = useState('');
  const [mediaIds, setMediaIds] = useState<string[]>([]);
  const [selectedAccounts, setSelectedAccounts] = useState<Record<string, TargetState>>({});

  const [scheduleDateTime, setScheduleDateTime] = useState(() => toLocalDateTimeInput());
  const [timezone, setTimezone] = useState(activeWorkspace?.timezone ?? 'UTC');

  const [accounts, setAccounts] = useState<AccountItem[]>([]);
  const [library, setLibrary] = useState<MediaItem[]>([]);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [previewTab, setPreviewTab] = useState<'facebook' | 'instagram'>('facebook');

  const [saving, setSaving] = useState(false);
  const [autosaveState, setAutosaveState] = useState<'idle' | 'saving' | 'saved'>('idle');
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [message, setMessage] = useState<{ tone: 'success' | 'danger' | 'warning' | 'info'; text: string } | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const dirtyRef = useRef(false);

  // Hydrate initial caption/hashtags/media from AI Studio redirect (?caption=...&hashtags=...&mediaId=...)
  useEffect(() => {
    if (postId) return;
    const initCaption = searchParams.get('caption');
    const initTags = searchParams.get('hashtags');
    const initMediaId = searchParams.get('mediaId');
    if (initCaption) setCaption(initCaption);
    if (initTags) setHashtagsText(initTags);
    if (initMediaId) {
      setMediaIds((prev) => (prev.includes(initMediaId) ? prev : [...prev, initMediaId]));
    }
  }, [postId, searchParams]);

  useEffect(() => {
    if (activeWorkspace?.timezone) setTimezone(activeWorkspace.timezone);
  }, [activeWorkspace?.timezone]);

  const loadRefs = useCallback(async () => {
    const [accRes, mediaRes] = await Promise.all([
      fetch('/api/social/accounts'),
      fetch('/api/media'),
    ]);
    if (accRes.ok) {
      const json = await accRes.json();
      setAccounts(json.accounts ?? []);
    }
    if (mediaRes.ok) {
      const json = await mediaRes.json();
      setLibrary(json.assets ?? []);
    }
  }, []);

  useEffect(() => {
    void loadRefs();
  }, [loadRefs]);

  useEffect(() => {
    if (!postId) return;
    setLoading(true);
    fetch(`/api/posts/${postId}`)
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) throw new Error(data.error?.message ?? 'Post not found.');
        const p = data.post;
        setCurrentPostId(p.id);
        setTitle(p.title ?? '');
        setCaption(p.caption ?? '');
        setHashtagsText((p.hashtags ?? []).join(' '));
        setCampaign(p.campaign ?? '');
        setMediaIds(p.mediaAssetIds ?? []);
        setOverallStatus(p.overallStatus);
        setApprovalStatus(p.approvalStatus);
        const sel: Record<string, TargetState> = {};
        for (const t of p.targets ?? []) {
          sel[t.socialAccountId] = {
            socialAccountId: t.socialAccountId,
            captionOverride: t.captionOverride ?? '',
          };
          if (t.scheduledAt) {
            setScheduleDateTime(toLocalDateTimeInput(new Date(t.scheduledAt)));
          }
          if (t.timezone) setTimezone(t.timezone);
        }
        setSelectedAccounts(sel);
      })
      .catch((err) => setMessage({ tone: 'danger', text: err instanceof Error ? err.message : 'Load error' }))
      .finally(() => setLoading(false));
  }, [postId]);

  const hashtags = useMemo(
    () =>
      hashtagsText
        .split(/[\s,]+/)
        .map((h) => h.trim())
        .filter(Boolean)
        .map((h) => (h.startsWith('#') ? h : `#${h}`)),
    [hashtagsText]
  );

  const selectedMedia = useMemo(
    () => mediaIds.map((id) => library.find((m) => m.id === id)).filter(Boolean) as MediaItem[],
    [mediaIds, library]
  );

  const selectedAccountList = useMemo(
    () => accounts.filter((a) => Boolean(selectedAccounts[a.id])),
    [accounts, selectedAccounts]
  );

  const validationWarnings = useMemo(() => {
    const warnings: string[] = [];
    const combinedLength = caption.trim().length + (hashtags.length ? hashtags.join(' ').length + 2 : 0);

    for (const acc of selectedAccountList) {
      if (acc.status === 'disconnected' || acc.status === 'expired' || acc.status === 'revoked') {
        warnings.push(`${acc.accountName} (${acc.provider}) is ${acc.status} — reconnect before publishing.`);
      }
      if (!acc.capabilities.supportsTextOnly && selectedMedia.length === 0) {
        warnings.push(`${acc.accountName} (Instagram) requires at least one image or video.`);
      }
      if (combinedLength > acc.capabilities.maxCaptionLength) {
        warnings.push(`${acc.accountName} exceeds max caption length (${acc.capabilities.maxCaptionLength} chars).`);
      }
      if (hashtags.length > acc.capabilities.maxHashtags) {
        warnings.push(`${acc.accountName} exceeds max hashtag count (${acc.capabilities.maxHashtags}).`);
      }
    }
    return warnings;
  }, [caption, hashtags, selectedAccountList, selectedMedia.length]);

  const buildPayload = useCallback(
    () => ({
      title: title.trim() || undefined,
      caption,
      hashtags,
      mediaAssetIds: mediaIds,
      campaign: campaign.trim() || undefined,
      format:
        selectedMedia.length === 0
          ? 'text_only'
          : selectedMedia.length > 1
            ? 'carousel'
            : selectedMedia[0]?.mediaType === 'video'
              ? 'video'
              : 'image',
      targets: Object.values(selectedAccounts).map((t) => ({
        socialAccountId: t.socialAccountId,
        captionOverride: t.captionOverride.trim() || null,
        timezone,
      })),
    }),
    [title, caption, hashtags, mediaIds, campaign, selectedMedia, selectedAccounts, timezone]
  );

  const persistDraft = useCallback(
    async (silent = false): Promise<string | null> => {
      if (silent) setAutosaveState('saving');
      else setSaving(true);
      try {
        const payload = buildPayload();
        const url = currentPostId ? `/api/posts/${currentPostId}` : '/api/posts';
        const method = currentPostId ? 'PATCH' : 'POST';
        const res = await fetch(url, {
          method,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        const data = await res.json();
        if (!res.ok) {
          if (!silent) setMessage({ tone: 'danger', text: data.error?.message ?? 'Failed to save draft.' });
          return null;
        }
        const savedId = currentPostId ?? data.id;
        dirtyRef.current = false;
        if (!currentPostId && data.id) {
          setCurrentPostId(data.id);
          window.history.replaceState(null, '', `/posts/${data.id}`);
        }
        if (silent) setAutosaveState('saved');
        else setMessage({ tone: 'success', text: 'Draft saved.' });
        return savedId;
      } catch {
        if (silent) setAutosaveState('idle');
        setMessage({
          tone: 'danger',
          text: 'Unable to reach the server. Make sure `npm run dev` is running and try again.',
        });
        return null;
      } finally {
        setSaving(false);
      }
    },
    [buildPayload, currentPostId]
  );

  // Debounced autosave for existing drafts
  useEffect(() => {
    if (!currentPostId || !dirtyRef.current || overallStatus !== 'draft') return;
    const timer = setTimeout(() => {
      void persistDraft(true);
    }, 2500);
    return () => clearTimeout(timer);
  }, [title, caption, hashtagsText, campaign, mediaIds, selectedAccounts, currentPostId, overallStatus, persistDraft]);

  const handleUpload = async (file: File) => {
    setUploading(true);
    setMessage(null);
    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('folder', 'composer');
      const res = await fetch('/api/media', { method: 'POST', body: fd });
      const data = await res.json();
      if (!res.ok) {
        setMessage({ tone: 'danger', text: data.error?.message ?? 'Upload failed.' });
        return;
      }
      setLibrary((prev) => [data.asset, ...prev]);
      setMediaIds((prev) => (prev.includes(data.asset.id) ? prev : [...prev, data.asset.id]));
      dirtyRef.current = true;
    } catch {
      setMessage({ tone: 'danger', text: 'Upload failed — unable to reach the server.' });
    } finally {
      setUploading(false);
    }
  };

  const handleSchedule = async () => {
    setActionLoading('schedule');
    setMessage(null);
    try {
      const id = await persistDraft(true);
      if (!id) return;
      const iso = new Date(scheduleDateTime).toISOString();
      const res = await fetch(`/api/posts/${id}/schedule`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ scheduledAt: iso, timezone }),
      });
      const data = await res.json();
      if (!res.ok) {
        setMessage({ tone: 'danger', text: data.error?.message ?? 'Scheduling failed.' });
        return;
      }
      const errs = (data.outcomes ?? []).filter((o: { error?: string }) => o.error);
      if (errs.length > 0) {
        setMessage({
          tone: 'warning',
          text: errs.map((e: { provider: string; error: string }) => `${e.provider}: ${e.error}`).join(' | '),
        });
      } else {
        setOverallStatus('scheduled');
        setMessage({
          tone: 'success',
          text: `Scheduled ${data.outcomes?.length ?? 0} target(s). View independent status in Publishing Queue.`,
        });
      }
    } catch {
      setMessage({
        tone: 'danger',
        text: 'Unable to reach the server. Make sure `npm run dev` is running and try again.',
      });
    } finally {
      setActionLoading(null);
    }
  };

  const handlePublishNow = async () => {
    setActionLoading('publish');
    setMessage(null);
    try {
      const id = await persistDraft(true);
      if (!id) return;
      const res = await fetch(`/api/posts/${id}/publish`, { method: 'POST' });
      const data = await res.json();
      if (!res.ok) {
        setMessage({ tone: 'danger', text: data.error?.message ?? 'Publish request failed.' });
        return;
      }
      const errs = (data.outcomes ?? []).filter((o: { error?: string }) => o.error);
      if (errs.length > 0) {
        setMessage({
          tone: 'warning',
          text: errs.map((e: { provider: string; error: string }) => `${e.provider}: ${e.error}`).join(' | '),
        });
      } else {
        setOverallStatus('scheduled');
        setMessage({
          tone: 'success',
          text: data.message ?? 'Queued for immediate publication on the worker.',
        });
      }
    } catch {
      setMessage({
        tone: 'danger',
        text: 'Unable to reach the server. Make sure `npm run dev` is running and try again.',
      });
    } finally {
      setActionLoading(null);
    }
  };

  const handleRequestApproval = async () => {
    setActionLoading('approval');
    setMessage(null);
    try {
      const id = await persistDraft(true);
      if (!id) return;
      const res = await fetch(`/api/posts/${id}/request-approval`, { method: 'POST' });
      const data = await res.json();
      if (!res.ok) {
        setMessage({ tone: 'danger', text: data.error?.message ?? 'Could not request approval.' });
        return;
      }
      setApprovalStatus('pending_approval');
      setOverallStatus('pending_approval');
      setMessage({ tone: 'success', text: 'Submitted for reviewer approval.' });
    } catch {
      setMessage({
        tone: 'danger',
        text: 'Unable to reach the server. Make sure `npm run dev` is running and try again.',
      });
    } finally {
      setActionLoading(null);
    }
  };

  const handleDuplicate = async () => {
    if (!currentPostId) return;
    const res = await fetch(`/api/posts/${currentPostId}/duplicate`, { method: 'POST' });
    const data = await res.json();
    if (res.ok && data.id) {
      router.push(`/posts/${data.id}`);
    }
  };

  const handleDelete = async () => {
    if (!currentPostId) return;
    const res = await fetch(`/api/posts/${currentPostId}`, { method: 'DELETE' });
    if (res.ok) router.push('/queue');
  };

  const toggleAccount = (acc: AccountItem) => {
    dirtyRef.current = true;
    setSelectedAccounts((prev) => {
      const next = { ...prev };
      if (next[acc.id]) delete next[acc.id];
      else next[acc.id] = { socialAccountId: acc.id, captionOverride: '' };
      return next;
    });
  };

  if (loading) return <LoadingBlock label="Loading composer..." />;

  const statusMeta = getStatusMeta(overallStatus);
  const previewAccount = selectedAccountList.find((a) => a.provider === previewTab);
  const previewCaption =
    (previewAccount && selectedAccounts[previewAccount.id]?.captionOverride.trim()) || caption;
  const fullPreviewText = [previewCaption.trim(), hashtags.join(' ')].filter(Boolean).join('\n\n');

  return (
    <div>
      <PageHeader
        title={currentPostId ? 'Edit Post' : 'Create Post'}
        description="Draft, preview per platform, validate format requirements, and schedule through the persistent worker."
        actions={
          <div className="flex items-center gap-2">
            <Badge tone={statusMeta.tone}>{statusMeta.label}</Badge>
            {autosaveState === 'saving' && <span className="text-xs text-muted">Saving...</span>}
            {autosaveState === 'saved' && (
              <span className="inline-flex items-center gap-1 text-xs text-emerald-600">
                <Check className="h-3.5 w-3.5" /> Saved
              </span>
            )}
            {currentPostId && (
              <>
                <Button variant="outline" size="sm" onClick={() => void handleDuplicate()}>
                  <Copy className="h-3.5 w-3.5" /> Duplicate
                </Button>
                <Button variant="ghost" size="sm" onClick={() => void handleDelete()}>
                  <Trash2 className="h-3.5 w-3.5 text-rose-600" />
                </Button>
              </>
            )}
          </div>
        }
      />

      {message && (
        <Alert tone={message.tone} className="mb-5">
          {message.text}
        </Alert>
      )}

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Left: Editor */}
        <div className="space-y-5 lg:col-span-7">
          <Card className="p-5 space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <Label htmlFor="post-title">Internal title (optional)</Label>
                <Input
                  id="post-title"
                  placeholder="e.g., Weekend Launch Announcement"
                  value={title}
                  onChange={(e) => {
                    dirtyRef.current = true;
                    setTitle(e.target.value);
                  }}
                />
              </div>
              <div>
                <Label htmlFor="post-campaign">Campaign tag (optional)</Label>
                <Input
                  id="post-campaign"
                  placeholder="e.g., Festive-2026"
                  value={campaign}
                  onChange={(e) => {
                    dirtyRef.current = true;
                    setCampaign(e.target.value);
                  }}
                />
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <Label htmlFor="post-caption" className="mb-0">
                  Primary caption
                </Label>
                <span className="text-[11px] text-muted tabular-nums">
                  {caption.length} chars (IG limit: 2,200)
                </span>
              </div>
              <Textarea
                id="post-caption"
                rows={6}
                placeholder="Write your post copy here, or generate a starting draft in AI Studio..."
                value={caption}
                onChange={(e) => {
                  dirtyRef.current = true;
                  setCaption(e.target.value);
                }}
              />
            </div>

            <div>
              <Label htmlFor="post-hashtags">Hashtags (space or comma separated)</Label>
              <Input
                id="post-hashtags"
                placeholder="#brandlaunch #smallbusiness #kolkata"
                value={hashtagsText}
                onChange={(e) => {
                  dirtyRef.current = true;
                  setHashtagsText(e.target.value);
                }}
              />
              {hashtags.length > 0 && (
                <p className="mt-1.5 text-[11px] text-muted">
                  {hashtags.length} tag(s): {hashtags.join(' ')}
                </p>
              )}
            </div>

            {/* Media Attachments */}
            <div>
              <div className="flex items-center justify-between mb-2">
                <Label className="mb-0">Media attachments</Label>
                <div className="flex gap-2">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp,video/mp4,video/quicktime,video/webm"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void handleUpload(f);
                      e.target.value = '';
                    }}
                  />
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    loading={uploading}
                    onClick={() => fileInputRef.current?.click()}
                  >
                    <Upload className="h-3.5 w-3.5" /> Upload
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => setPickerOpen(true)}
                  >
                    <ImageIcon className="h-3.5 w-3.5" /> From Library
                  </Button>
                </div>
              </div>

              {selectedMedia.length === 0 ? (
                <p className="rounded-lg border border-dashed border-slate-300 bg-slate-50/70 px-4 py-5 text-center text-xs text-muted">
                  No media attached. (Required for Instagram Professional posts.)
                </p>
              ) : (
                <div className="grid grid-cols-3 gap-3 sm:grid-cols-4">
                  {selectedMedia.map((m) => (
                    <div
                      key={m.id}
                      className="group relative overflow-hidden rounded-lg border border-line bg-slate-100 aspect-square"
                    >
                      {m.mediaType === 'image' ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={m.url} alt={m.originalName} className="h-full w-full object-cover" />
                      ) : (
                        <video src={m.url} className="h-full w-full object-cover" muted />
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          dirtyRef.current = true;
                          setMediaIds((prev) => prev.filter((id) => id !== m.id));
                        }}
                        className="absolute right-1 top-1 rounded-full bg-slate-900/70 p-1 text-white opacity-90 hover:bg-rose-600"
                        aria-label="Remove media"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </Card>

          {/* Target Accounts & Overrides */}
          <Card className="p-5 space-y-4">
            <div>
              <h2 className="text-sm font-semibold text-ink">Select Social Accounts</h2>
              <p className="text-xs text-muted mt-0.5">
                Each account tracks its own publishing outcome and supports custom caption overrides.
              </p>
            </div>

            {accounts.length === 0 ? (
              <Alert tone="warning">
                No connected social accounts yet. You can still save this post as a draft and connect
                accounts later under <strong>Connected Accounts</strong>.
              </Alert>
            ) : (
              <div className="space-y-3">
                {accounts.map((acc) => {
                  const selected = selectedAccounts[acc.id];
                  const meta = getStatusMeta(acc.status);
                  return (
                    <div
                      key={acc.id}
                      className={`rounded-xl border p-3.5 transition-colors ${
                        selected ? 'border-brand-400 bg-brand-50/30' : 'border-line bg-white'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-3">
                        <label className="flex items-center gap-3 cursor-pointer flex-1 min-w-0">
                          <input
                            type="checkbox"
                            checked={Boolean(selected)}
                            onChange={() => toggleAccount(acc)}
                            className="h-4 w-4 rounded border-slate-300 text-brand-600 focus:ring-brand-500"
                          />
                          <div className="min-w-0">
                            <p className="truncate text-sm font-medium text-ink">{acc.accountName}</p>
                            <div className="flex items-center gap-2 mt-0.5">
                              <PlatformPill provider={acc.provider} size="xs" />
                              <Badge tone={meta.tone}>{meta.label}</Badge>
                            </div>
                          </div>
                        </label>
                      </div>
                      {selected && (
                        <div className="mt-3 pt-3 border-t border-line/70">
                          <Label htmlFor={`override-${acc.id}`}>
                            Platform-specific caption override (optional)
                          </Label>
                          <Textarea
                            id={`override-${acc.id}`}
                            rows={2}
                            placeholder="Leave blank to use primary caption"
                            value={selected.captionOverride}
                            onChange={(e) => {
                              dirtyRef.current = true;
                              setSelectedAccounts((prev) => ({
                                ...prev,
                                [acc.id]: {
                                  socialAccountId: acc.id,
                                  captionOverride: e.target.value,
                                },
                              }));
                            }}
                          />
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {validationWarnings.length > 0 && (
              <Alert tone="warning" title="Format & account validation checks">
                <ul className="list-disc pl-4 space-y-1">
                  {validationWarnings.map((w) => (
                    <li key={w} className="flex items-start gap-1">
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5 text-amber-600" />
                      <span>{w}</span>
                    </li>
                  ))}
                </ul>
              </Alert>
            )}
          </Card>

          {/* Scheduling & Actions */}
          <Card className="p-5 space-y-4">
            <h2 className="text-sm font-semibold text-ink">Schedule & Publish</h2>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <Label htmlFor="schedule-dt">Publish date & time</Label>
                <Input
                  id="schedule-dt"
                  type="datetime-local"
                  value={scheduleDateTime}
                  onChange={(e) => setScheduleDateTime(e.target.value)}
                />
              </div>
              <div>
                <Label htmlFor="schedule-tz">Timezone</Label>
                <Select
                  id="schedule-tz"
                  value={timezone}
                  onChange={(e) => setTimezone(e.target.value)}
                >
                  {COMMON_TIMEZONES.map((tz) => (
                    <option key={tz} value={tz}>
                      {tz}
                    </option>
                  ))}
                </Select>
              </div>
            </div>

            <div className="flex flex-wrap gap-2 pt-1">
              <Button variant="outline" loading={saving} onClick={() => void persistDraft(false)}>
                Save Draft
              </Button>
              <Button
                variant="secondary"
                loading={actionLoading === 'approval'}
                onClick={() => void handleRequestApproval()}
              >
                <ShieldCheck className="h-4 w-4" />
                Request Approval
              </Button>
              <Button
                variant="outline"
                loading={actionLoading === 'schedule'}
                onClick={() => void handleSchedule()}
              >
                <CalendarClock className="h-4 w-4" />
                Schedule
              </Button>
              <Button
                loading={actionLoading === 'publish'}
                onClick={() => void handlePublishNow()}
              >
                <Send className="h-4 w-4" />
                Publish Now
              </Button>
            </div>
            {approvalStatus !== 'not_required' && (
              <p className="text-xs text-muted">
                Approval status: <strong>{approvalStatus.replace(/_/g, ' ')}</strong>
              </p>
            )}
          </Card>
        </div>

        {/* Right: Platform Previews */}
        <div className="lg:col-span-5">
          <div className="sticky top-24 space-y-4">
            <Card className="p-5">
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-sm font-semibold text-ink">Platform Preview</h2>
                <div className="inline-flex rounded-lg border border-line bg-slate-100 p-0.5 text-xs">
                  <button
                    type="button"
                    onClick={() => setPreviewTab('facebook')}
                    className={`rounded-md px-3 py-1 font-medium transition-colors ${
                      previewTab === 'facebook' ? 'bg-white text-ink shadow-sm' : 'text-muted'
                    }`}
                  >
                    Facebook
                  </button>
                  <button
                    type="button"
                    onClick={() => setPreviewTab('instagram')}
                    className={`rounded-md px-3 py-1 font-medium transition-colors ${
                      previewTab === 'instagram' ? 'bg-white text-ink shadow-sm' : 'text-muted'
                    }`}
                  >
                    Instagram
                  </button>
                </div>
              </div>

              <div className="rounded-xl border border-line bg-white overflow-hidden">
                <div className="flex items-center gap-2.5 p-3 border-b border-line">
                  <div className="h-9 w-9 rounded-full bg-brand-100 text-brand-700 flex items-center justify-center text-xs font-bold">
                    {(previewAccount?.accountName || activeWorkspace?.name || 'P').slice(0, 1).toUpperCase()}
                  </div>
                  <div>
                    <p className="text-xs font-semibold text-ink">
                      {previewAccount?.accountName || activeWorkspace?.name || 'Your Page'}
                    </p>
                    <p className="text-[10px] text-muted">
                      {previewTab === 'facebook' ? 'Facebook Page preview' : 'Instagram feed preview'}
                    </p>
                  </div>
                </div>

                {previewTab === 'facebook' && (
                  <div className="px-3.5 py-3 text-[13px] text-ink whitespace-pre-wrap leading-relaxed min-h-[56px]">
                    {fullPreviewText || (
                      <span className="text-slate-400">Your caption preview will appear here...</span>
                    )}
                  </div>
                )}

                {selectedMedia.length > 0 ? (
                  <div className="relative aspect-square bg-slate-100 overflow-hidden">
                    {selectedMedia[0]!.mediaType === 'image' ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={selectedMedia[0]!.url}
                        alt={selectedMedia[0]!.originalName}
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <video src={selectedMedia[0]!.url} className="h-full w-full object-cover" controls />
                    )}
                    {selectedMedia.length > 1 && (
                      <span className="absolute right-2.5 top-2.5 rounded-full bg-slate-900/75 px-2 py-0.5 text-[10px] font-semibold text-white">
                        1 / {selectedMedia.length}
                      </span>
                    )}
                  </div>
                ) : previewTab === 'instagram' ? (
                  <div className="flex aspect-square items-center justify-center bg-slate-50 text-xs text-muted px-6 text-center">
                    Instagram requires an image or video attachment.
                  </div>
                ) : null}

                {previewTab === 'instagram' && (
                  <div className="px-3.5 py-3 text-[13px] text-ink whitespace-pre-wrap leading-relaxed">
                    <span className="font-semibold mr-1.5">
                      {previewAccount?.username || activeWorkspace?.slug || 'account'}
                    </span>
                    {fullPreviewText || (
                      <span className="text-slate-400">Your caption preview will appear here...</span>
                    )}
                  </div>
                )}
              </div>
            </Card>
          </div>
        </div>
      </div>

      {/* Media Picker Modal */}
      <Modal
        open={pickerOpen}
        onClose={() => setPickerOpen(false)}
        title="Select from Media Library"
        maxWidth="max-w-2xl"
      >
        {library.length === 0 ? (
          <p className="text-xs text-muted py-6 text-center">
            No media uploaded yet. Upload files directly in the composer or Media Library.
          </p>
        ) : (
          <div className="grid grid-cols-3 gap-3 sm:grid-cols-4">
            {library.map((item) => {
              const active = mediaIds.includes(item.id);
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    dirtyRef.current = true;
                    setMediaIds((prev) =>
                      prev.includes(item.id) ? prev.filter((id) => id !== item.id) : [...prev, item.id]
                    );
                  }}
                  className={`relative overflow-hidden rounded-lg border-2 text-left transition-all ${
                    active ? 'border-brand-600 ring-2 ring-brand-200' : 'border-line hover:border-slate-300'
                  }`}
                >
                  <div className="aspect-square bg-slate-100">
                    {item.mediaType === 'image' ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={item.url} alt={item.originalName} className="h-full w-full object-cover" />
                    ) : (
                      <video src={item.url} className="h-full w-full object-cover" muted />
                    )}
                  </div>
                  <div className="p-1.5 bg-white">
                    <p className="truncate text-[10px] font-medium text-ink">{item.originalName}</p>
                    <p className="text-[9px] text-muted">{formatBytes(item.sizeBytes)}</p>
                  </div>
                </button>
              );
            })}
          </div>
        )}
        <div className="mt-4 flex justify-end">
          <Button onClick={() => setPickerOpen(false)}>Done</Button>
        </div>
      </Modal>
    </div>
  );
}
