'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  AlertTriangle,
  CalendarClock,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  ExternalLink,
  FileText,
  Film,
  Forward,
  Globe,
  Hash,
  ImagePlus,
  Loader2,
  MapPin,
  MessageCircle,
  MoreHorizontal,
  ShieldCheck,
  Smile,
  ThumbsUp,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { PostAudience } from '@social-ai/types';
import { useWorkspace } from '@/components/workspace-context';
import {
  Alert,
  Badge,
  Button,
  Input,
  Label,
  LoadingBlock,
  Modal,
  Select,
} from '@/components/ui/primitives';
import {
  COMMON_TIMEZONES,
  formatBytes,
  formatDateInTz,
  getStatusMeta,
  toZonedDateTimeInput,
  zonedDateTimeToIso,
} from '@/lib/utils';
import {
  getTextCardPreset,
  renderTextCardPng,
  TEXT_CARD_MAX_CHARS,
  TEXT_CARD_PRESETS,
} from '@/lib/text-card';

interface AccountItem {
  id: string;
  provider: 'facebook' | 'instagram';
  accountName: string;
  username: string | null;
  avatarUrl?: string | null;
  status: string;
  capabilities: {
    supportsTextOnly: boolean;
    maxCaptionLength: number;
    maxHashtags: number;
    maxCarouselItems: number;
  };
}

interface MediaItem {
  id: string;
  originalName: string;
  mimeType: string;
  mediaType: 'image' | 'video';
  sizeBytes: number;
  url: string;
}

interface TargetState {
  socialAccountId: string;
  captionOverride: string;
  status?: string;
  providerPermalink?: string | null;
  normalizedError?: { message?: string } | null;
}

const POPULAR_EMOJIS = [
  '😊', '🔥', '🎉', '❤️', '👏', '✨', '🚀', '🙌',
  '💯', '😍', '🙏', '👍', '💡', '📣', '⭐', '🌟',
  '😂', '🥳', '💪', '🎯', '📌', '⚡', '🌈', '🤝',
];

const AUDIENCE_COUNTRIES: Array<{ code: string; label: string }> = [
  { code: 'IN', label: 'India' },
  { code: 'US', label: 'United States' },
  { code: 'GB', label: 'United Kingdom' },
  { code: 'BD', label: 'Bangladesh' },
  { code: 'AE', label: 'UAE' },
  { code: 'SG', label: 'Singapore' },
  { code: 'CA', label: 'Canada' },
  { code: 'AU', label: 'Australia' },
];

export function PostComposer({ postId }: { postId?: string }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { activeWorkspace } = useWorkspace();

  const [currentPostId, setCurrentPostId] = useState<string | undefined>(postId);
  const [loading, setLoading] = useState(Boolean(postId));
  const [overallStatus, setOverallStatus] = useState('draft');
  const [approvalStatus, setApprovalStatus] = useState('not_required');

  const [title, setTitle] = useState('');
  const [caption, setCaption] = useState('');
  const [hashtagsText, setHashtagsText] = useState('');
  const [campaign, setCampaign] = useState('');
  const [mediaIds, setMediaIds] = useState<string[]>([]);
  const [gifUrl, setGifUrl] = useState('');
  const [backgroundStyle, setBackgroundStyle] = useState('none');
  const [audience, setAudience] = useState<PostAudience>({ type: 'public', countries: [] });
  const [selectedAccounts, setSelectedAccounts] = useState<Record<string, TargetState>>({});

  const [scheduleDateTime, setScheduleDateTime] = useState(() =>
    toZonedDateTimeInput(new Date(Date.now() + 60 * 60_000), activeWorkspace?.timezone ?? 'UTC')
  );
  const [timezone, setTimezone] = useState(activeWorkspace?.timezone ?? 'UTC');
  const timezoneRef = useRef(timezone);
  timezoneRef.current = timezone;

  const [accounts, setAccounts] = useState<AccountItem[]>([]);
  const [library, setLibrary] = useState<MediaItem[]>([]);

  const [pickerOpen, setPickerOpen] = useState(false);
  const [gifModalOpen, setGifModalOpen] = useState(false);
  const [gifTab, setGifTab] = useState<'url' | 'upload'>('url');
  const [gifInput, setGifInput] = useState('');
  const [gifError, setGifError] = useState<string | null>(null);
  const [audienceModalOpen, setAudienceModalOpen] = useState(false);
  const [customCountry, setCustomCountry] = useState('');
  const [scheduleModalOpen, setScheduleModalOpen] = useState(false);
  const [showHashtags, setShowHashtags] = useState(false);
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [showMoreOptions, setShowMoreOptions] = useState(false);
  const [isDragOver, setIsDragOver] = useState(false);

  const [saving, setSaving] = useState(false);
  const [autosaveState, setAutosaveState] = useState<'idle' | 'saving' | 'saved'>('idle');
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [message, setMessage] = useState<{
    tone: 'success' | 'danger' | 'warning' | 'info';
    text: string;
  } | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const gifFileInputRef = useRef<HTMLInputElement | null>(null);
  const captionRef = useRef<HTMLTextAreaElement | null>(null);
  const dirtyRef = useRef(false);
  const pollTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const autoSelectedRef = useRef(false);

  const stopPolling = useCallback(() => {
    if (pollTimerRef.current) {
      clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  }, []);

  useEffect(() => stopPolling, [stopPolling]);

  // Hydrate initial caption/hashtags/media from AI Studio redirect (?caption=...&hashtags=...&mediaId=...)
  useEffect(() => {
    if (postId) return;
    const initCaption = searchParams.get('caption');
    const initTags = searchParams.get('hashtags');
    const initMediaId = searchParams.get('mediaId');
    if (initCaption) setCaption(initCaption);
    if (initTags) {
      setHashtagsText(initTags);
      setShowHashtags(true);
    }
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
      const fbAccounts = (json.accounts ?? []).filter((a: AccountItem) => a.provider === 'facebook');
      setAccounts(fbAccounts);
      if (!autoSelectedRef.current && !loading && fbAccounts.length === 1) {
        const only = fbAccounts[0] as AccountItem;
        setSelectedAccounts((prev) => {
          if (Object.keys(prev).length > 0) return prev;
          autoSelectedRef.current = true;
          return { [only.id]: { socialAccountId: only.id, captionOverride: '' } };
        });
      }
    }
    if (mediaRes.ok) {
      const json = await mediaRes.json();
      setLibrary(json.assets ?? []);
    }
  }, [loading]);

  useEffect(() => {
    void loadRefs();
  }, [loadRefs]);

  useEffect(() => {
    if (loading || autoSelectedRef.current || accounts.length !== 1) return;
    if (Object.keys(selectedAccounts).length > 0) {
      autoSelectedRef.current = true;
      return;
    }
    const only = accounts[0]!;
    autoSelectedRef.current = true;
    setSelectedAccounts({ [only.id]: { socialAccountId: only.id, captionOverride: '' } });
  }, [loading, accounts, selectedAccounts]);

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
        const tags = (p.hashtags ?? []).join(' ');
        setHashtagsText(tags);
        if (tags) setShowHashtags(true);
        setCampaign(p.campaign ?? '');
        setMediaIds(p.mediaAssetIds ?? []);
        setGifUrl(p.gifUrl ?? '');
        setGifInput(p.gifUrl ?? '');
        setBackgroundStyle(p.backgroundStyle ?? 'none');
        setAudience(
          p.audience?.type === 'restricted'
            ? { type: 'restricted', countries: p.audience.countries ?? [] }
            : { type: 'public', countries: [] }
        );
        setOverallStatus(p.overallStatus);
        setApprovalStatus(p.approvalStatus);
        const sel: Record<string, TargetState> = {};
        for (const t of p.targets ?? []) {
          sel[t.socialAccountId] = {
            socialAccountId: t.socialAccountId,
            captionOverride: t.captionOverride ?? '',
            status: t.status,
            providerPermalink: t.providerPermalink ?? null,
            normalizedError: t.normalizedError ?? null,
          };
          if (t.scheduledAt) {
            setScheduleDateTime(
              toZonedDateTimeInput(new Date(t.scheduledAt), t.timezone || timezoneRef.current || 'UTC')
            );
          }
          if (t.timezone) setTimezone(t.timezone);
        }
        setSelectedAccounts(sel);
      })
      .catch((err) =>
        setMessage({ tone: 'danger', text: err instanceof Error ? err.message : 'Load error' })
      )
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

  const hasGifAttachment = useMemo(
    () => Boolean(gifUrl.trim()) || selectedMedia.some((m) => m.mimeType === 'image/gif'),
    [gifUrl, selectedMedia]
  );

  const canUseBackground = selectedMedia.length === 0 && !gifUrl.trim();

  const activeBackground = useMemo(() => {
    if (!canUseBackground) return null;
    if (caption.length > TEXT_CARD_MAX_CHARS) return null;
    return getTextCardPreset(backgroundStyle);
  }, [canUseBackground, caption.length, backgroundStyle]);

  const validationWarnings = useMemo(() => {
    const warnings: string[] = [];
    const combinedLength =
      caption.trim().length + (hashtags.length ? hashtags.join(' ').length + 2 : 0);

    for (const acc of selectedAccountList) {
      if (acc.status === 'disconnected' || acc.status === 'expired' || acc.status === 'revoked') {
        warnings.push(
          `${acc.accountName} (${acc.provider}) is ${acc.status} — reconnect before publishing.`
        );
      }
      if (!acc.capabilities.supportsTextOnly && selectedMedia.length === 0 && !gifUrl.trim()) {
        warnings.push(`${acc.accountName} requires at least one image or video.`);
      }
      if (combinedLength > acc.capabilities.maxCaptionLength) {
        warnings.push(
          `${acc.accountName} exceeds max caption length (${acc.capabilities.maxCaptionLength} chars).`
        );
      }
      if (hashtags.length > acc.capabilities.maxHashtags) {
        warnings.push(
          `${acc.accountName} exceeds max hashtag count (${acc.capabilities.maxHashtags}).`
        );
      }
    }
    return warnings;
  }, [caption, hashtags, selectedAccountList, selectedMedia.length, gifUrl]);

  const buildPayload = useCallback(
    (overrides?: { mediaAssetIds?: string[]; targetCaptionOverride?: string | null }) => {
      const effectiveMediaIds = overrides?.mediaAssetIds ?? mediaIds;
      const effectiveFormat =
        effectiveMediaIds.length === 0
          ? 'text_only'
          : effectiveMediaIds.length > 1
            ? 'carousel'
            : overrides?.mediaAssetIds
              ? 'image'
              : selectedMedia[0]?.mediaType === 'video'
                ? 'video'
                : 'image';
      return {
        title: title.trim() || undefined,
        caption,
        hashtags,
        mediaAssetIds: effectiveMediaIds,
        gifUrl: effectiveMediaIds.length === 0 && gifUrl.trim() ? gifUrl.trim() : null,
        backgroundStyle:
          canUseBackground && getTextCardPreset(backgroundStyle) ? backgroundStyle : null,
        audience: {
          type: audience.type,
          countries: audience.type === 'restricted' ? audience.countries : [],
        },
        campaign: campaign.trim() || undefined,
        format: effectiveFormat,
        targets: Object.values(selectedAccounts).map((t) => ({
          socialAccountId: t.socialAccountId,
          captionOverride:
            overrides?.targetCaptionOverride !== undefined
              ? t.captionOverride.trim() || overrides.targetCaptionOverride
              : t.captionOverride.trim() || null,
          timezone,
        })),
      };
    },
    [
      title,
      caption,
      hashtags,
      mediaIds,
      gifUrl,
      backgroundStyle,
      canUseBackground,
      audience,
      campaign,
      selectedMedia,
      selectedAccounts,
      timezone,
    ]
  );

  const persistDraft = useCallback(
    async (
      silent = false,
      overrides?: { mediaAssetIds?: string[]; targetCaptionOverride?: string | null }
    ): Promise<string | null> => {
      if (audience.type === 'restricted' && audience.countries.length === 0) {
        setMessage({
          tone: 'danger',
          text: 'Select at least one country under Post audience, or switch back to Public.',
        });
        return null;
      }
      if (!silent) setSaving(true);
      setAutosaveState('saving');
      try {
        const payload = buildPayload(overrides);
        if (!currentPostId) {
          const res = await fetch('/api/posts', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
          });
          const data = await res.json();
          if (!res.ok) {
            if (!silent) {
              setMessage({ tone: 'danger', text: data.error?.message ?? 'Failed to save draft.' });
            }
            setAutosaveState('idle');
            return null;
          }
          setCurrentPostId(data.id);
          dirtyRef.current = false;
          setAutosaveState('saved');
          window.history.replaceState(null, '', `/posts/${data.id}`);
          if (!silent) setMessage({ tone: 'success', text: 'Draft saved.' });
          return data.id;
        }

        const res = await fetch(`/api/posts/${currentPostId}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        const data = await res.json();
        if (!res.ok) {
          if (!silent) {
            setMessage({ tone: 'danger', text: data.error?.message ?? 'Failed to update draft.' });
          }
          setAutosaveState('idle');
          return null;
        }
        dirtyRef.current = false;
        setAutosaveState('saved');
        if (!silent) setMessage({ tone: 'success', text: 'Draft saved.' });
        return currentPostId;
      } catch {
        setAutosaveState('idle');
        if (!silent) {
          setMessage({
            tone: 'danger',
            text: 'Unable to reach the server. Make sure `npm run dev` is running and try again.',
          });
        }
        return null;
      } finally {
        if (!silent) setSaving(false);
      }
    },
    [audience, buildPayload, currentPostId]
  );

  // Debounced autosave once a post exists and user edits
  useEffect(() => {
    if (!currentPostId || !dirtyRef.current) return;
    if (audience.type === 'restricted' && audience.countries.length === 0) return;
    const timer = setTimeout(() => {
      void persistDraft(true);
    }, 1800);
    return () => clearTimeout(timer);
  }, [
    caption,
    hashtagsText,
    title,
    campaign,
    mediaIds,
    gifUrl,
    audience,
    selectedAccounts,
    currentPostId,
    persistDraft,
  ]);

  const uploadFiles = async (files: FileList | File[]) => {
    const fileArray = Array.from(files);
    if (fileArray.length === 0) return;
    setUploading(true);
    setMessage(null);
    try {
      for (const file of fileArray) {
        const fd = new FormData();
        fd.append('file', file);
        const res = await fetch('/api/media', { method: 'POST', body: fd });
        const data = await res.json();
        if (!res.ok) {
          setMessage({ tone: 'danger', text: data.error?.message ?? 'Upload failed.' });
          break;
        }
        setLibrary((prev) => [data.asset, ...prev]);
        setMediaIds((prev) => [...prev, data.asset.id]);
        setGifUrl('');
        setBackgroundStyle('none');
        dirtyRef.current = true;
      }
    } catch {
      setMessage({
        tone: 'danger',
        text: 'Upload failed — unable to reach the server. Make sure `npm run dev` is running.',
      });
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
      if (gifFileInputRef.current) gifFileInputRef.current.value = '';
    }
  };

  const handleDropFiles = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragOver(false);
    if (e.dataTransfer.files?.length) {
      void uploadFiles(e.dataTransfer.files);
    }
  };

  const insertEmoji = (emoji: string) => {
    const el = captionRef.current;
    dirtyRef.current = true;
    if (el && typeof el.selectionStart === 'number') {
      const start = el.selectionStart;
      const end = el.selectionEnd ?? start;
      setCaption((prev) => prev.slice(0, start) + emoji + prev.slice(end));
      requestAnimationFrame(() => {
        el.focus();
        el.setSelectionRange(start + emoji.length, start + emoji.length);
      });
    } else {
      setCaption((prev) => `${prev}${emoji}`);
    }
  };

  const handleAttachGifUrl = () => {
    const trimmed = gifInput.trim();
    if (!trimmed) {
      setGifError('Paste a GIF URL starting with https://');
      return;
    }
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
        setGifError('URL must start with https:// or http://');
        return;
      }
    } catch {
      setGifError('Enter a valid URL (e.g., https://media.giphy.com/...)');
      return;
    }
    setGifError(null);
    setGifUrl(trimmed);
    setMediaIds([]);
    setBackgroundStyle('none');
    dirtyRef.current = true;
    setGifModalOpen(false);
  };

  const toggleCountry = (code: string) => {
    const clean = code.trim().toUpperCase();
    if (!/^[A-Z]{2}$/.test(clean)) return;
    dirtyRef.current = true;
    setAudience((prev) => {
      const exists = prev.countries.includes(clean);
      const countries = exists
        ? prev.countries.filter((c) => c !== clean)
        : prev.countries.length < 25
          ? [...prev.countries, clean]
          : prev.countries;
      return { type: 'restricted', countries };
    });
  };

  const prepareTextCardOverride = async (): Promise<
    { mediaAssetIds: string[]; targetCaptionOverride: string } | undefined
  > => {
    if (!activeBackground || !caption.trim()) return undefined;
    const blob = await renderTextCardPng(caption, activeBackground);
    const file = new File([blob], `text-card-${activeBackground.id}-${Date.now()}.png`, {
      type: 'image/png',
    });
    const fd = new FormData();
    fd.append('file', file);
    fd.append('folder', 'text-cards');
    fd.append('altText', caption.trim().slice(0, 140));
    const res = await fetch('/api/media', { method: 'POST', body: fd });
    const data = await res.json();
    if (!res.ok || !data.asset?.id) {
      throw new Error(data.error?.message ?? 'Could not upload styled text card.');
    }
    return { mediaAssetIds: [data.asset.id as string], targetCaptionOverride: '' };
  };

  const handleSchedule = async () => {
    if (selectedAccountList.length === 0) {
      setScheduleModalOpen(false);
      setMessage({
        tone: 'danger',
        text: 'Select a Facebook Page at the top before scheduling.',
      });
      return;
    }
    setActionLoading('schedule');
    setMessage(null);
    try {
      const cardOverrides = await prepareTextCardOverride();
      const id = await persistDraft(true, cardOverrides);
      if (!id) return;
      stopPolling();
      const iso = zonedDateTimeToIso(scheduleDateTime, timezone);
      if (!iso) {
        setMessage({ tone: 'danger', text: 'Please select a valid future date and time.' });
        return;
      }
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
      setScheduleModalOpen(false);
      if (errs.length > 0) {
        setMessage({
          tone: 'warning',
          text: errs
            .map((e: { provider: string; error: string }) => `${e.provider}: ${e.error}`)
            .join(' | '),
        });
      } else {
        setOverallStatus('scheduled');
        const formatted = formatDateInTz(iso, timezone);
        setMessage({
          tone: data.workerOnline === false ? 'warning' : 'success',
          text:
            data.workerOnline === false
              ? `Scheduled for ${formatted} (${timezone}), but the background worker is offline. Start \`npm run dev:worker\` (or restart \`npm run dev\`) so it publishes on time.`
              : `Scheduled ${data.outcomes?.length ?? 0} target(s) for ${formatted} (${timezone}).`,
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
    if (selectedAccountList.length === 0) {
      setMessage({
        tone: 'danger',
        text: 'Select a Facebook Page at the top before clicking Post.',
      });
      return;
    }
    setActionLoading('publish');
    setMessage(null);
    try {
      const cardOverrides = await prepareTextCardOverride();
      const id = await persistDraft(true, cardOverrides);
      if (!id) return;
      stopPolling();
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
          text: errs
            .map((e: { provider: string; error: string }) => `${e.provider}: ${e.error}`)
            .join(' | '),
        });
      } else if (data.workerOnline === false) {
        setOverallStatus('scheduled');
        setMessage({
          tone: 'warning',
          text:
            data.message ??
            'Publishing job saved, but the background worker is offline. Start `npm run dev:worker` (or restart `npm run dev`) to publish it.',
        });
      } else {
        setOverallStatus('scheduled');
        setMessage({
          tone: 'info',
          text: 'Queued for immediate publishing — waiting for background worker confirmation...',
        });
        let attempts = 0;
        pollTimerRef.current = setInterval(async () => {
          attempts += 1;
          try {
            const pollRes = await fetch(`/api/posts/${id}`, { cache: 'no-store' });
            if (pollRes.ok) {
              const pollData = await pollRes.json();
              const p = pollData.post;
              if (p?.targets) {
                setSelectedAccounts((prev) => {
                  const next = { ...prev };
                  for (const t of p.targets as Array<{
                    socialAccountId: string;
                    status?: string;
                    providerPermalink?: string | null;
                    normalizedError?: { message?: string } | null;
                  }>) {
                    if (next[t.socialAccountId]) {
                      next[t.socialAccountId] = {
                        ...next[t.socialAccountId]!,
                        status: t.status,
                        providerPermalink: t.providerPermalink ?? null,
                        normalizedError: t.normalizedError ?? null,
                      };
                    }
                  }
                  return next;
                });
              }
              if (p?.overallStatus && !['scheduled', 'publishing'].includes(p.overallStatus)) {
                stopPolling();
                setOverallStatus(p.overallStatus);
                if (p.overallStatus === 'published') {
                  setMessage({
                    tone: 'success',
                    text: 'Published live to your Facebook Page!',
                  });
                } else {
                  const targetErrors = (p.targets ?? [])
                    .map((t: { normalizedError?: { message?: string } | null }) => t.normalizedError?.message)
                    .filter(Boolean)
                    .join(' | ');
                  setMessage({
                    tone: p.overallStatus === 'failed' ? 'danger' : 'warning',
                    text:
                      targetErrors ||
                      `Finished with status "${getStatusMeta(p.overallStatus).label}". Check Publishing Queue for details.`,
                  });
                }
                return;
              }
              if (p?.overallStatus === 'publishing') {
                setOverallStatus('publishing');
              }
            }
          } catch {
            // Keep retrying within cap
          }
          if (attempts >= 12) {
            stopPolling();
            setMessage({
              tone: 'info',
              text: 'Still processing in the background worker. Check the Publishing Queue for live status.',
            });
          }
        }, 2500);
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
  const previewAccount = selectedAccountList[0] ?? accounts[0];
  const previewCaption =
    (previewAccount && selectedAccounts[previewAccount.id]?.captionOverride.trim()) || caption;
  const previewTarget = previewAccount ? selectedAccounts[previewAccount.id] : undefined;
  const audienceSummary =
    audience.type === 'restricted' && audience.countries.length > 0
      ? `Restricted · ${audience.countries.join(', ')}`
      : 'Public';

  const charCount = caption.length;
  const maxChars = previewAccount?.capabilities.maxCaptionLength ?? 63206;

  return (
    <div className="grid gap-5 lg:grid-cols-[440px_1fr] xl:grid-cols-[460px_1fr] lg:min-h-[calc(100vh-8rem)] items-stretch">
      {/* Left Column: Create Post Editor with sticky bottom action bar */}
      <div className="flex flex-col rounded-2xl border border-line bg-white shadow-sm overflow-hidden lg:max-h-[calc(100vh-8rem)]">
        {/* Header */}
        <div className="flex items-center justify-between gap-2 border-b border-line px-4 py-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <Link
              href="/queue"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-slate-100 text-muted hover:bg-slate-200 hover:text-ink transition-colors"
              aria-label="Back to Publishing Queue"
              title="Back to Publishing Queue"
            >
              <X className="h-4 w-4" />
            </Link>
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#1877F2] text-sm font-bold text-white">
              f
            </span>
            <h1 className="truncate text-base font-semibold text-ink">
              {currentPostId ? 'Edit Post' : 'Create Post'}
            </h1>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {autosaveState === 'saving' && (
              <span className="text-[11px] text-muted">Saving...</span>
            )}
            {autosaveState === 'saved' && (
              <span className="inline-flex items-center gap-1 text-[11px] text-emerald-600">
                <Check className="h-3 w-3" /> Saved
              </span>
            )}
            <Badge tone={statusMeta.tone}>{statusMeta.label}</Badge>
            {currentPostId && (
              <>
                <button
                  type="button"
                  onClick={() => void handleDuplicate()}
                  className="rounded-lg p-1.5 text-muted hover:bg-slate-100 hover:text-ink"
                  title="Duplicate post"
                >
                  <Copy className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => void handleDelete()}
                  className="rounded-lg p-1.5 text-muted hover:bg-rose-50 hover:text-rose-600"
                  title="Delete post"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </>
            )}
          </div>
        </div>

        {/* Scrollable Composer Body */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {/* Connected Facebook Page Picker */}
          {accounts.length === 0 ? (
            <div className="rounded-xl border border-dashed border-line bg-slate-50 px-4 py-3 flex items-center justify-between gap-3">
              <p className="text-xs text-muted">Connect a Facebook Page to publish.</p>
              <Link href="/accounts">
                <Button size="sm" variant="outline">
                  Connect Page
                </Button>
              </Link>
            </div>
          ) : (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-medium text-muted">Post to</span>
                {selectedAccountList.length === 0 && (
                  <span className="text-[11px] font-medium text-rose-600">Select a Page</span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {accounts.map((acc) => {
                  const active = Boolean(selectedAccounts[acc.id]);
                  return (
                    <button
                      key={acc.id}
                      type="button"
                      onClick={() => toggleAccount(acc)}
                      className={`inline-flex items-center gap-2 rounded-full border px-2.5 py-1.5 text-xs font-medium transition-all ${
                        active
                          ? 'border-[#1877F2] bg-[#1877F2]/10 text-[#1877F2] ring-1 ring-[#1877F2]/25'
                          : 'border-dashed border-slate-300 bg-white text-muted hover:border-slate-400 hover:text-ink'
                      }`}
                    >
                      {acc.avatarUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={acc.avatarUrl}
                          alt={acc.accountName}
                          referrerPolicy="no-referrer"
                          className="h-5 w-5 rounded-full object-cover"
                        />
                      ) : (
                        <span className="flex h-5 w-5 items-center justify-center rounded-full bg-[#1877F2] text-[10px] font-bold text-white">
                          {acc.accountName.slice(0, 1).toUpperCase()}
                        </span>
                      )}
                      <span className="max-w-[160px] truncate">{acc.accountName}</span>
                      <span
                        className={`flex h-4 w-4 items-center justify-center rounded-full border ${
                          active
                            ? 'border-[#1877F2] bg-[#1877F2] text-white'
                            : 'border-slate-300 bg-white'
                        }`}
                      >
                        {active && <Check className="h-2.5 w-2.5" />}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Written Post Text Area (with optional Facebook-style Background Color Card) */}
          <div className="relative rounded-xl border border-line bg-white overflow-visible transition-all focus-within:border-[#1877F2] focus-within:ring-2 focus-within:ring-[#1877F2]/15">
            <div
              className={`rounded-t-xl transition-all ${
                activeBackground ? 'px-5 py-8 flex items-center justify-center min-h-[190px]' : ''
              }`}
              style={activeBackground ? { background: activeBackground.cssBackground } : undefined}
            >
              <textarea
                ref={captionRef}
                rows={activeBackground ? 4 : 5}
                value={caption}
                onChange={(e) => {
                  dirtyRef.current = true;
                  setCaption(e.target.value);
                }}
                placeholder={
                  previewAccount
                    ? `Write something for ${previewAccount.accountName}...`
                    : 'Write your Facebook Page post...'
                }
                className={`w-full resize-none bg-transparent focus:outline-none leading-relaxed ${
                  activeBackground
                    ? 'text-center text-xl font-bold text-white placeholder:text-white/75 drop-shadow-sm'
                    : 'px-3.5 pt-3 pb-2 text-sm text-ink placeholder:text-slate-400'
                }`}
              />
            </div>

            {canUseBackground && (
              <div className="flex items-center gap-1.5 overflow-x-auto border-t border-line/60 px-3 py-2 bg-white">
                <button
                  type="button"
                  onClick={() => {
                    dirtyRef.current = true;
                    setBackgroundStyle('none');
                  }}
                  title="No background"
                  aria-label="No background"
                  className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md border text-[10px] font-semibold transition-all ${
                    backgroundStyle === 'none' || !activeBackground
                      ? 'border-[#1877F2] bg-slate-100 text-ink ring-1 ring-[#1877F2]/30'
                      : 'border-slate-300 bg-white text-muted hover:bg-slate-50'
                  }`}
                >
                  ⊘
                </button>
                {TEXT_CARD_PRESETS.map((preset) => {
                  const selected = activeBackground?.id === preset.id;
                  const tooLong = caption.length > TEXT_CARD_MAX_CHARS;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      disabled={tooLong}
                      onClick={() => {
                        dirtyRef.current = true;
                        setBackgroundStyle(preset.id);
                      }}
                      title={
                        tooLong
                          ? `Keep text under ${TEXT_CARD_MAX_CHARS} chars for background cards`
                          : preset.label
                      }
                      aria-label={preset.label}
                      style={{ background: preset.cssBackground }}
                      className={`h-6 w-6 shrink-0 rounded-md transition-all disabled:opacity-40 disabled:cursor-not-allowed ${
                        selected
                          ? 'ring-2 ring-offset-1 ring-[#1877F2] scale-105'
                          : 'hover:scale-105'
                      }`}
                    />
                  );
                })}
              </div>
            )}

            {canUseBackground && caption.length > TEXT_CARD_MAX_CHARS && backgroundStyle !== 'none' && (
              <p className="border-t border-amber-100 bg-amber-50 px-3 py-1 text-[11px] text-amber-800">
                Background cards support up to {TEXT_CARD_MAX_CHARS} characters — posting as standard text.
              </p>
            )}

            {showHashtags && (
              <div className="border-t border-line/70 px-3 py-2 bg-slate-50/60">
                <div className="flex items-center gap-2">
                  <Hash className="h-3.5 w-3.5 text-muted shrink-0" />
                  <input
                    type="text"
                    value={hashtagsText}
                    onChange={(e) => {
                      dirtyRef.current = true;
                      setHashtagsText(e.target.value);
                    }}
                    placeholder="Add hashtags separated by space or comma"
                    className="w-full bg-transparent text-xs text-ink placeholder:text-slate-400 focus:outline-none"
                  />
                </div>
              </div>
            )}

            <div className="flex items-center justify-between border-t border-line/70 px-3 py-2">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setShowHashtags((v) => !v)}
                  className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium transition-colors ${
                    showHashtags || hashtags.length > 0
                      ? 'bg-[#1877F2]/10 text-[#1877F2]'
                      : 'text-muted hover:bg-slate-100 hover:text-ink'
                  }`}
                >
                  <Hash className="h-3 w-3" />
                  {hashtags.length > 0 ? `${hashtags.length} tag${hashtags.length > 1 ? 's' : ''}` : 'Hashtags'}
                </button>
              </div>

              <div className="flex items-center gap-2">
                <span className="text-[11px] text-muted tabular-nums">
                  {charCount.toLocaleString()} / {maxChars.toLocaleString()}
                </span>
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => setShowEmojiPicker((v) => !v)}
                    className="rounded-md p-1 text-muted hover:bg-slate-100 hover:text-ink"
                    aria-label="Insert emoji"
                    title="Insert emoji"
                  >
                    <Smile className="h-4 w-4" />
                  </button>
                  {showEmojiPicker && (
                    <div className="absolute right-0 bottom-8 z-20 w-56 rounded-xl border border-line bg-white p-2 shadow-lg">
                      <div className="grid grid-cols-6 gap-1">
                        {POPULAR_EMOJIS.map((emoji) => (
                          <button
                            key={emoji}
                            type="button"
                            onClick={() => {
                              insertEmoji(emoji);
                              setShowEmojiPicker(false);
                            }}
                            className="flex h-8 w-8 items-center justify-center rounded-lg text-base hover:bg-slate-100"
                          >
                            {emoji}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Media Dropzone (Photos / Videos) */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragOver(true);
            }}
            onDragLeave={() => setIsDragOver(false)}
            onDrop={handleDropFiles}
            className={`rounded-xl border border-dashed transition-colors ${
              isDragOver
                ? 'border-[#1877F2] bg-[#1877F2]/5'
                : 'border-slate-300 bg-slate-50/70 hover:border-slate-400'
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/quicktime,video/webm"
              multiple
              className="hidden"
              onChange={(e) => {
                if (e.target.files?.length) void uploadFiles(e.target.files);
              }}
            />

            {selectedMedia.length === 0 ? (
              <div className="flex flex-col items-center justify-center gap-1.5 px-4 py-6 text-center">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={uploading}
                  className="flex flex-col items-center gap-1.5 focus:outline-none"
                >
                  <span className="flex h-10 w-10 items-center justify-center rounded-full bg-white text-ink shadow-sm border border-line">
                    {uploading ? (
                      <Loader2 className="h-4 w-4 animate-spin text-[#1877F2]" />
                    ) : (
                      <ImagePlus className="h-4 w-4" />
                    )}
                  </span>
                  <span className="text-sm font-medium text-ink">
                    {uploading ? 'Uploading...' : 'Add photos or videos'}
                  </span>
                  <span className="text-xs text-muted">or drag and drop</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPickerOpen(true)}
                  className="mt-1 text-[11px] font-medium text-[#1877F2] hover:underline"
                >
                  Choose from Media Library
                </button>
              </div>
            ) : (
              <div className="p-3 space-y-2.5">
                <div className="grid grid-cols-3 gap-2">
                  {selectedMedia.map((item) => (
                    <div
                      key={item.id}
                      className="relative group aspect-square rounded-lg overflow-hidden border border-line bg-white"
                    >
                      {item.mediaType === 'image' ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={item.url}
                          alt={item.originalName}
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <video src={item.url} className="h-full w-full object-cover" muted />
                      )}
                      {item.mimeType === 'image/gif' && (
                        <span className="absolute bottom-1 left-1 rounded bg-slate-900/75 px-1.5 py-0.5 text-[9px] font-semibold text-white">
                          GIF
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          dirtyRef.current = true;
                          setMediaIds((prev) => prev.filter((id) => id !== item.id));
                        }}
                        className="absolute right-1 top-1 flex h-6 w-6 items-center justify-center rounded-full bg-slate-900/75 text-white hover:bg-slate-900"
                        aria-label={`Remove ${item.originalName}`}
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </div>
                  ))}
                </div>
                <div className="flex items-center gap-3 text-[11px]">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={uploading}
                    className="inline-flex items-center gap-1 font-medium text-[#1877F2] hover:underline"
                  >
                    <Upload className="h-3 w-3" />
                    {uploading ? 'Uploading...' : 'Add more'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setPickerOpen(true)}
                    className="font-medium text-muted hover:text-ink hover:underline"
                  >
                    From Library
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Add to post tile row: GIF only (no Get messages / Get WhatsApp messages) */}
          <div className="space-y-2">
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => {
                  setGifError(null);
                  setGifInput(gifUrl);
                  setGifModalOpen(true);
                }}
                className={`flex flex-col items-center justify-center gap-1 rounded-xl border px-5 py-3 min-w-[104px] transition-colors ${
                  hasGifAttachment
                    ? 'border-emerald-300 bg-emerald-50 text-emerald-700'
                    : 'border-line bg-white text-ink hover:bg-slate-50'
                }`}
              >
                <Film className="h-5 w-5" />
                <span className="text-xs font-medium">
                  {hasGifAttachment ? 'GIF added' : 'GIF'}
                </span>
              </button>

              {gifUrl.trim() && (
                <div className="flex-1 min-w-0 flex items-center justify-between gap-2 rounded-xl border border-line bg-slate-50 px-3 py-2">
                  <div className="min-w-0">
                    <p className="text-[11px] font-medium text-ink">Animated GIF link attached</p>
                    <p className="truncate text-[10px] text-muted">{gifUrl}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      dirtyRef.current = true;
                      setGifUrl('');
                      setGifInput('');
                    }}
                    className="rounded-md p-1 text-muted hover:bg-white hover:text-ink"
                    aria-label="Remove GIF link"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Share -> Post audience */}
          <div className="space-y-2 pt-1">
            <p className="text-xs font-semibold text-ink">Share</p>
            <button
              type="button"
              onClick={() => setAudienceModalOpen(true)}
              className="flex w-full items-center justify-between gap-3 rounded-xl border border-line bg-white px-3.5 py-3 text-left transition-colors hover:bg-slate-50"
            >
              <div className="flex items-center gap-3 min-w-0">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-slate-100 text-ink">
                  {audience.type === 'restricted' ? (
                    <MapPin className="h-4 w-4 text-[#1877F2]" />
                  ) : (
                    <Globe className="h-4 w-4 text-ink" />
                  )}
                </span>
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-ink">Post audience</p>
                  <p className="truncate text-[11px] text-muted">{audienceSummary}</p>
                </div>
              </div>
              <ChevronRight className="h-4 w-4 shrink-0 text-muted" />
            </button>
          </div>

          {/* Collapsible More Options (Title, Campaign, Overrides, Approval) */}
          <div className="rounded-xl border border-line bg-white overflow-hidden">
            <button
              type="button"
              onClick={() => setShowMoreOptions((v) => !v)}
              className="flex w-full items-center justify-between px-3.5 py-2.5 text-xs font-medium text-muted hover:bg-slate-50 hover:text-ink"
            >
              <span>More options (title, campaign, overrides)</span>
              <ChevronDown
                className={`h-4 w-4 transition-transform ${showMoreOptions ? 'rotate-180' : ''}`}
              />
            </button>
            {showMoreOptions && (
              <div className="border-t border-line p-3.5 space-y-3 bg-slate-50/40">
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <Label htmlFor="post-title">Internal title</Label>
                    <Input
                      id="post-title"
                      placeholder="e.g., Launch announcement"
                      value={title}
                      onChange={(e) => {
                        dirtyRef.current = true;
                        setTitle(e.target.value);
                      }}
                    />
                  </div>
                  <div>
                    <Label htmlFor="post-campaign">Campaign tag</Label>
                    <Input
                      id="post-campaign"
                      placeholder="e.g., Winter-2026"
                      value={campaign}
                      onChange={(e) => {
                        dirtyRef.current = true;
                        setCampaign(e.target.value);
                      }}
                    />
                  </div>
                </div>

                {selectedAccountList.map((acc) => (
                  <div key={acc.id}>
                    <Label htmlFor={`override-${acc.id}`}>
                      Caption override for {acc.accountName} (optional)
                    </Label>
                    <Input
                      id={`override-${acc.id}`}
                      placeholder="Leave blank to use main post text"
                      value={selectedAccounts[acc.id]?.captionOverride ?? ''}
                      onChange={(e) => {
                        dirtyRef.current = true;
                        setSelectedAccounts((prev) => ({
                          ...prev,
                          [acc.id]: {
                            ...prev[acc.id]!,
                            captionOverride: e.target.value,
                          },
                        }));
                      }}
                    />
                  </div>
                ))}

                <div className="flex items-center justify-between gap-2 pt-1">
                  <span className="text-[11px] text-muted">
                    Approval: <strong>{approvalStatus.replace(/_/g, ' ')}</strong>
                  </span>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    loading={actionLoading === 'approval'}
                    onClick={() => void handleRequestApproval()}
                  >
                    <ShieldCheck className="h-3.5 w-3.5" />
                    Request Approval
                  </Button>
                </div>
              </div>
            )}
          </div>

          {activeWorkspace?.requireApproval && approvalStatus !== 'approved' && (
            <Alert tone="warning" className="text-xs">
              This workspace requires approval before publishing. Open <strong>More options</strong>{' '}
              and click <strong>Request Approval</strong>.
            </Alert>
          )}
        </div>

        {/* Pinned Alerts & Validation Feedback (always visible above footer) */}
        {(validationWarnings.length > 0 || message) && (
          <div className="border-t border-line bg-slate-50/70 px-4 py-2.5 space-y-2 max-h-40 overflow-y-auto">
            {validationWarnings.length > 0 && (
              <Alert tone="warning" title="Format & account checks">
                <ul className="space-y-1">
                  {validationWarnings.map((w) => (
                    <li key={w} className="flex items-start gap-1.5 text-xs">
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5 text-amber-600" />
                      <span>{w}</span>
                    </li>
                  ))}
                </ul>
              </Alert>
            )}
            {message && <Alert tone={message.tone}>{message.text}</Alert>}
          </div>
        )}

        {/* Sticky Bottom Action Bar (Save Draft icon | Schedule | Post) */}
        <div className="border-t border-line bg-white px-4 py-3 flex items-center gap-2.5">
          <button
            type="button"
            disabled={saving}
            onClick={() => void persistDraft(false)}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-line bg-white text-muted hover:bg-slate-50 hover:text-ink disabled:opacity-50 transition-colors"
            title="Save Draft"
            aria-label="Save Draft"
          >
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileText className="h-4 w-4" />}
          </button>

          <button
            type="button"
            onClick={() => setScheduleModalOpen(true)}
            disabled={actionLoading === 'schedule'}
            className="inline-flex h-10 items-center justify-center gap-2 rounded-lg border border-line bg-slate-50 px-4 text-sm font-medium text-ink hover:bg-slate-100 disabled:opacity-50 transition-colors whitespace-nowrap"
          >
            <CalendarClock className="h-4 w-4" />
            Schedule
          </button>

          <button
            type="button"
            disabled={actionLoading === 'publish'}
            onClick={() => void handlePublishNow()}
            className="inline-flex h-10 flex-1 items-center justify-center gap-2 rounded-lg bg-[#1877F2] px-5 text-sm font-semibold text-white hover:bg-[#166FE5] disabled:opacity-50 transition-colors shadow-sm"
          >
            {actionLoading === 'publish' && <Loader2 className="h-4 w-4 animate-spin" />}
            Post
          </button>
        </div>
      </div>

      {/* Right Column: Centered Facebook Post Preview Stage */}
      <div className="flex flex-col items-center justify-center rounded-2xl border border-line bg-slate-100/80 p-6 lg:p-10 min-h-[420px]">
        <div className="w-full max-w-[500px]">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-sm font-semibold text-ink">Preview</h2>
            <span className="text-[11px] text-muted">Facebook Page feed</span>
          </div>

          <div className="rounded-xl border border-line bg-white shadow-sm overflow-hidden">
            {/* Post Header */}
            <div className="flex items-center justify-between gap-3 px-4 py-3">
              <div className="flex items-center gap-2.5 min-w-0">
                {previewAccount?.avatarUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={previewAccount.avatarUrl}
                    alt={previewAccount.accountName}
                    referrerPolicy="no-referrer"
                    className="h-10 w-10 rounded-full object-cover border border-line shrink-0"
                  />
                ) : (
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#1877F2] text-sm font-bold text-white">
                    {(previewAccount?.accountName || activeWorkspace?.name || 'P')
                      .slice(0, 1)
                      .toUpperCase()}
                  </div>
                )}
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-ink">
                    {previewAccount?.accountName || activeWorkspace?.name || 'Your Facebook Page'}
                  </p>
                  <div className="flex items-center gap-1 text-[11px] text-muted">
                    <span>Just now</span>
                    <span>·</span>
                    <span
                      className="inline-flex items-center gap-0.5"
                      title={audienceSummary}
                    >
                      {audience.type === 'restricted' && audience.countries.length > 0 ? (
                        <>
                          <MapPin className="h-3 w-3" />
                          <span>{audience.countries.join(', ')}</span>
                        </>
                      ) : (
                        <Globe className="h-3 w-3" />
                      )}
                    </span>
                  </div>
                </div>
              </div>
              <MoreHorizontal className="h-5 w-5 text-muted shrink-0" />
            </div>

            {/* Written Post Body / Background Text Card */}
            {activeBackground ? (
              <>
                {hashtags.length > 0 && (
                  <div className="px-4 pb-2.5 text-sm text-[#1877F2] break-words">
                    {hashtags.join(' ')}
                  </div>
                )}
                <div
                  className="aspect-[4/3] w-full flex items-center justify-center px-8 py-6 text-center"
                  style={{ background: activeBackground.cssBackground }}
                >
                  <p
                    className={`font-bold text-white whitespace-pre-wrap break-words drop-shadow-sm leading-snug ${
                      previewCaption.trim().length <= 45
                        ? 'text-2xl sm:text-[28px]'
                        : previewCaption.trim().length <= 120
                          ? 'text-xl sm:text-2xl'
                          : 'text-base sm:text-lg'
                    }`}
                  >
                    {previewCaption.trim() || 'Your styled text post...'}
                  </p>
                </div>
              </>
            ) : (
              <div className="px-4 pb-3 text-[15px] text-ink whitespace-pre-wrap leading-relaxed min-h-[48px] break-words">
                {previewCaption.trim() || hashtags.length > 0 ? (
                  <>
                    {previewCaption.trim()}
                    {hashtags.length > 0 && (
                      <span className="block mt-2 text-sm text-[#1877F2]">
                        {hashtags.join(' ')}
                      </span>
                    )}
                  </>
                ) : (
                  <span className="text-sm text-slate-400">
                    Your written post preview will appear here...
                  </span>
                )}
              </div>
            )}

            {/* GIF URL Preview (when no uploaded media) */}
            {selectedMedia.length === 0 && gifUrl.trim() && (
              <div className="relative bg-slate-950/5 border-t border-line">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={gifUrl.trim()}
                  alt="Attached GIF preview"
                  referrerPolicy="no-referrer"
                  className="max-h-[420px] w-full object-contain bg-slate-100"
                />
                <span className="absolute bottom-2.5 left-2.5 rounded-md bg-slate-900/80 px-2 py-0.5 text-[11px] font-bold tracking-wide text-white">
                  GIF
                </span>
              </div>
            )}

            {/* Uploaded Media Preview Grid */}
            {selectedMedia.length === 1 && (
              <div className="relative bg-slate-100 border-t border-line">
                {selectedMedia[0]!.mediaType === 'image' ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={selectedMedia[0]!.url}
                    alt={selectedMedia[0]!.originalName}
                    className="max-h-[460px] w-full object-contain bg-slate-100"
                  />
                ) : (
                  <video
                    src={selectedMedia[0]!.url}
                    className="max-h-[460px] w-full bg-black object-contain"
                    controls
                  />
                )}
                {selectedMedia[0]!.mimeType === 'image/gif' && (
                  <span className="absolute bottom-2.5 left-2.5 rounded-md bg-slate-900/80 px-2 py-0.5 text-[11px] font-bold tracking-wide text-white">
                    GIF
                  </span>
                )}
              </div>
            )}

            {selectedMedia.length === 2 && (
              <div className="grid grid-cols-2 gap-0.5 bg-white border-t border-line">
                {selectedMedia.map((item) => (
                  <div key={item.id} className="aspect-square bg-slate-100 overflow-hidden">
                    {item.mediaType === 'image' ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={item.url} alt={item.originalName} className="h-full w-full object-cover" />
                    ) : (
                      <video src={item.url} className="h-full w-full object-cover" muted />
                    )}
                  </div>
                ))}
              </div>
            )}

            {selectedMedia.length >= 3 && (
              <div className="grid grid-cols-2 gap-0.5 bg-white border-t border-line">
                {selectedMedia.slice(0, 4).map((item, idx) => (
                  <div key={item.id} className="relative aspect-square bg-slate-100 overflow-hidden">
                    {item.mediaType === 'image' ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={item.url} alt={item.originalName} className="h-full w-full object-cover" />
                    ) : (
                      <video src={item.url} className="h-full w-full object-cover" muted />
                    )}
                    {idx === 3 && selectedMedia.length > 4 && (
                      <div className="absolute inset-0 flex items-center justify-center bg-slate-900/55 text-lg font-bold text-white">
                        +{selectedMedia.length - 4}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}

            {/* Facebook Engagement Footer (Visual Preview) */}
            <div className="flex items-center justify-around border-t border-line px-4 py-2.5 text-xs font-medium text-muted select-none">
              <span className="inline-flex items-center gap-1.5">
                <ThumbsUp className="h-4 w-4" /> Like
              </span>
              <span className="inline-flex items-center gap-1.5">
                <MessageCircle className="h-4 w-4" /> Comment
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Forward className="h-4 w-4" /> Share
              </span>
            </div>
          </div>

          {/* Live Link / Outcome Strip */}
          {previewTarget?.providerPermalink && (
            <div className="mt-3 flex items-center justify-center">
              <a
                href={previewTarget.providerPermalink}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-medium text-emerald-700 hover:bg-emerald-100"
              >
                <ExternalLink className="h-3.5 w-3.5" /> View live post on Facebook
              </a>
            </div>
          )}
        </div>
      </div>

      {/* Add GIF Modal (URL or File Upload) */}
      <Modal
        open={gifModalOpen}
        onClose={() => setGifModalOpen(false)}
        title="Add GIF"
        maxWidth="max-w-lg"
      >
        <div className="space-y-4">
          <div className="inline-flex rounded-lg border border-line bg-slate-50 p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setGifTab('url')}
              className={`rounded-md px-3 py-1.5 font-medium ${
                gifTab === 'url' ? 'bg-white text-ink shadow-sm' : 'text-muted'
              }`}
            >
              Paste GIF URL
            </button>
            <button
              type="button"
              onClick={() => setGifTab('upload')}
              className={`rounded-md px-3 py-1.5 font-medium ${
                gifTab === 'upload' ? 'bg-white text-ink shadow-sm' : 'text-muted'
              }`}
            >
              Upload GIF / MP4
            </button>
          </div>

          {gifTab === 'url' ? (
            <div className="space-y-3">
              <div>
                <Label htmlFor="gif-url-input">Public GIF URL</Label>
                <Input
                  id="gif-url-input"
                  placeholder="https://media.giphy.com/media/.../giphy.gif"
                  value={gifInput}
                  onChange={(e) => {
                    setGifInput(e.target.value);
                    setGifError(null);
                  }}
                />
                {gifError && <p className="mt-1 text-xs text-rose-600">{gifError}</p>}
              </div>

              {gifInput.trim().startsWith('http') && (
                <div className="rounded-xl border border-line bg-slate-100 overflow-hidden">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={gifInput.trim()}
                    alt="GIF preview"
                    referrerPolicy="no-referrer"
                    className="max-h-56 w-full object-contain"
                  />
                </div>
              )}

              <p className="text-[11px] text-muted">
                Published as a link share on your Facebook Page feed.
                {selectedMedia.length > 0
                  ? ' Attaching a GIF link replaces currently attached photos/videos.'
                  : ''}
              </p>

              <div className="flex items-center justify-end gap-2 pt-1">
                {gifUrl && (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => {
                      dirtyRef.current = true;
                      setGifUrl('');
                      setGifInput('');
                      setGifModalOpen(false);
                    }}
                  >
                    Remove GIF
                  </Button>
                )}
                <Button type="button" onClick={handleAttachGifUrl}>
                  Attach GIF
                </Button>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <input
                ref={gifFileInputRef}
                type="file"
                accept="image/gif,video/mp4,video/webm"
                className="hidden"
                onChange={(e) => {
                  if (e.target.files?.length) {
                    void uploadFiles(e.target.files);
                    setGifModalOpen(false);
                  }
                }}
              />
              <button
                type="button"
                onClick={() => gifFileInputRef.current?.click()}
                disabled={uploading}
                className="flex w-full flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-slate-300 bg-slate-50 px-4 py-8 text-center hover:border-[#1877F2] hover:bg-[#1877F2]/5"
              >
                <Film className="h-6 w-6 text-ink" />
                <span className="text-sm font-medium text-ink">
                  {uploading ? 'Uploading...' : 'Choose a .gif or looping .mp4 file'}
                </span>
                <span className="text-[11px] text-muted">
                  Tip: Meta Graph API preserves animation for .mp4 video uploads; raw .gif files uploaded via /photos render statically on Facebook.
                </span>
              </button>
            </div>
          )}
        </div>
      </Modal>

      {/* Post Audience Modal */}
      <Modal
        open={audienceModalOpen}
        onClose={() => setAudienceModalOpen(false)}
        title="Post audience"
        maxWidth="max-w-md"
      >
        <div className="space-y-3">
          <button
            type="button"
            onClick={() => {
              dirtyRef.current = true;
              setAudience({ type: 'public', countries: [] });
            }}
            className={`flex w-full items-start gap-3 rounded-xl border p-3.5 text-left transition-colors ${
              audience.type === 'public'
                ? 'border-[#1877F2] bg-[#1877F2]/5'
                : 'border-line hover:bg-slate-50'
            }`}
          >
            <Globe className="h-5 w-5 shrink-0 mt-0.5 text-[#1877F2]" />
            <div>
              <p className="text-sm font-semibold text-ink">Public</p>
              <p className="text-xs text-muted">Anyone on or off Facebook can see this post.</p>
            </div>
          </button>

          <button
            type="button"
            onClick={() => {
              dirtyRef.current = true;
              setAudience((prev) => ({
                type: 'restricted',
                countries: prev.countries.length > 0 ? prev.countries : ['IN'],
              }));
            }}
            className={`flex w-full items-start gap-3 rounded-xl border p-3.5 text-left transition-colors ${
              audience.type === 'restricted'
                ? 'border-[#1877F2] bg-[#1877F2]/5'
                : 'border-line hover:bg-slate-50'
            }`}
          >
            <MapPin className="h-5 w-5 shrink-0 mt-0.5 text-[#1877F2]" />
            <div>
              <p className="text-sm font-semibold text-ink">Restricted by country</p>
              <p className="text-xs text-muted">
                Applies Meta Graph API <code>targeting.geo_locations.countries</code>.
              </p>
            </div>
          </button>

          {audience.type === 'restricted' && (
            <div className="space-y-2.5 pt-1">
              <div className="flex flex-wrap gap-1.5">
                {AUDIENCE_COUNTRIES.map((c) => {
                  const active = audience.countries.includes(c.code);
                  return (
                    <button
                      key={c.code}
                      type="button"
                      onClick={() => toggleCountry(c.code)}
                      className={`rounded-full border px-2.5 py-1 text-xs font-medium transition-colors ${
                        active
                          ? 'border-[#1877F2] bg-[#1877F2] text-white'
                          : 'border-line bg-white text-muted hover:text-ink'
                      }`}
                    >
                      {c.label} ({c.code})
                    </button>
                  );
                })}
              </div>
              <div className="flex gap-2">
                <Input
                  placeholder="Add ISO code (e.g. DE)"
                  value={customCountry}
                  maxLength={2}
                  onChange={(e) => setCustomCountry(e.target.value.toUpperCase())}
                />
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    if (/^[A-Z]{2}$/.test(customCountry)) {
                      toggleCountry(customCountry);
                      setCustomCountry('');
                    }
                  }}
                >
                  Add
                </Button>
              </div>
              {audience.countries.length > 0 && (
                <p className="text-[11px] text-muted">
                  Selected: <strong>{audience.countries.join(', ')}</strong>
                </p>
              )}
            </div>
          )}

          <div className="flex justify-end pt-2">
            <Button type="button" onClick={() => setAudienceModalOpen(false)}>
              Done
            </Button>
          </div>
        </div>
      </Modal>

      {/* Schedule Post Modal */}
      <Modal
        open={scheduleModalOpen}
        onClose={() => setScheduleModalOpen(false)}
        title="Schedule post"
        maxWidth="max-w-md"
      >
        <div className="space-y-4">
          <p className="text-xs text-muted">
            Pick when the background worker should publish this post to your selected Facebook Page(s).
          </p>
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
          <div className="flex justify-end gap-2 pt-1">
            <Button type="button" variant="outline" onClick={() => setScheduleModalOpen(false)}>
              Cancel
            </Button>
            <Button
              type="button"
              loading={actionLoading === 'schedule'}
              onClick={() => void handleSchedule()}
            >
              <CalendarClock className="h-4 w-4" />
              Confirm Schedule
            </Button>
          </div>
        </div>
      </Modal>

      {/* Media Library Picker Modal */}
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
                    setGifUrl('');
                    setBackgroundStyle('none');
                    setMediaIds((prev) =>
                      prev.includes(item.id) ? prev.filter((id) => id !== item.id) : [...prev, item.id]
                    );
                  }}
                  className={`relative overflow-hidden rounded-lg border-2 text-left transition-all ${
                    active
                      ? 'border-[#1877F2] ring-2 ring-[#1877F2]/20'
                      : 'border-line hover:border-slate-300'
                  }`}
                >
                  <div className="aspect-square bg-slate-100">
                    {item.mediaType === 'image' ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={item.url}
                        alt={item.originalName}
                        className="h-full w-full object-cover"
                      />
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
