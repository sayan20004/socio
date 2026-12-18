'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  CheckCircle2,
  ExternalLink,
  Eye,
  EyeOff,
  Heart,
  Image as ImageIcon,
  Inbox,
  MessageSquare,
  Play,
  RefreshCw,
  Search,
  Send,
  Sparkles,
} from 'lucide-react';
import { useWorkspace } from '@/components/workspace-context';
import { PlatformPill } from '@/components/brand/logo';
import {
  Alert,
  Badge,
  Button,
  Card,
  EmptyState,
  Input,
  LoadingBlock,
  PageHeader,
  Select,
  Textarea,
} from '@/components/ui/primitives';
import { formatDateInTz } from '@/lib/utils';

interface CommentMessage {
  externalId: string;
  authorName: string;
  authorUsername: string | null;
  text: string;
  isReply: boolean;
  fromAccount: boolean;
  timestamp: string;
}

interface CommentThread {
  id: string;
  socialAccountId: string;
  accountName: string;
  accountUsername: string | null;
  provider: 'facebook' | 'instagram';
  externalThreadId: string;
  externalPostId: string | null;
  postCaption: string | null;
  postPermalink: string | null;
  postMediaUrl: string | null;
  postThumbnailUrl: string | null;
  postMediaType: string | null;
  postLikeCount: number | null;
  postCommentsCount: number | null;
  postPublishedAt: string | null;
  participantName: string;
  participantUsername: string | null;
  lastMessagePreview: string;
  status: 'open' | 'pending' | 'resolved';
  lastMessageAt: string;
  messages: CommentMessage[];
}

interface InboxResponse {
  counts: { total: number; open: number; resolved: number };
  conversations: CommentThread[];
}

interface ReplySuggestion {
  tone?: string;
  text?: string;
}

export default function SocialInboxPage() {
  const { activeWorkspace } = useWorkspace();
  const [threads, setThreads] = useState<CommentThread[]>([]);
  const [counts, setCounts] = useState({ total: 0, open: 0, resolved: 0 });
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const [statusFilter, setStatusFilter] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');

  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [replyText, setReplyText] = useState('');
  const [sendingReply, setSendingReply] = useState(false);
  const [suggesting, setSuggesting] = useState(false);
  const [suggestions, setSuggestions] = useState<ReplySuggestion[]>([]);
  const [showPreview, setShowPreview] = useState(true);
  const [mediaLoadError, setMediaLoadError] = useState(false);
  const [videoLoadError, setVideoLoadError] = useState(false);
  const [tryPlayVideo, setTryPlayVideo] = useState(false);
  const [notice, setNotice] = useState<{ tone: 'success' | 'warning' | 'danger' | 'info'; text: string } | null>(null);

  const loadInbox = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      params.set('provider', 'facebook');
      if (statusFilter !== 'all') params.set('status', statusFilter);
      if (searchQuery.trim()) params.set('q', searchQuery.trim());
      const res = await fetch(`/api/inbox?${params.toString()}`);
      if (!res.ok) return;
      const data = (await res.json()) as InboxResponse;
      setThreads(data.conversations ?? []);
      setCounts(data.counts ?? { total: 0, open: 0, resolved: 0 });
      setSelectedId((prev) => {
        if (prev && data.conversations.some((c) => c.id === prev)) return prev;
        return data.conversations[0]?.id ?? null;
      });
    } finally {
      setLoading(false);
    }
  }, [statusFilter, searchQuery]);

  useEffect(() => {
    if (activeWorkspace?.id) void loadInbox();
  }, [activeWorkspace?.id, loadInbox]);

  const selected = threads.find((t) => t.id === selectedId) ?? null;

  useEffect(() => {
    setSuggestions([]);
    setReplyText('');
    setMediaLoadError(false);
    setVideoLoadError(false);
    setTryPlayVideo(false);
  }, [selectedId, selected?.postMediaUrl, selected?.postThumbnailUrl]);

  const handleSync = async () => {
    setSyncing(true);
    setNotice(null);
    try {
      const res = await fetch('/api/inbox/sync', { method: 'POST' });
      const data = await res.json();
      if (!res.ok) {
        setNotice({ tone: 'danger', text: data.error?.message ?? 'Could not sync comments.' });
        return;
      }
      if (data.errors?.length) {
        setNotice({
          tone: 'warning',
          text: `Synced ${data.syncedComments ?? 0} comment(s) (${data.withPreview ?? 0} with preview) from ${data.syncedAccounts ?? 0} account(s). Notes: ${data.errors.join(' | ')}`,
        });
      } else {
        setNotice({
          tone: 'success',
          text: `Synced ${data.syncedComments ?? 0} comment(s) (${data.withPreview ?? 0} with preview) from ${data.syncedAccounts ?? 0} account(s).`,
        });
      }
      setMediaLoadError(false);
      setVideoLoadError(false);
      setTryPlayVideo(false);
      await loadInbox();
    } catch {
      setNotice({ tone: 'danger', text: 'Unable to reach the server. Try again.' });
    } finally {
      setSyncing(false);
    }
  };

  const handleSuggestReplies = async () => {
    if (!selected) return;
    const commentText = selected.messages[0]?.text ?? selected.lastMessagePreview;
    setSuggesting(true);
    setNotice(null);
    try {
      const res = await fetch('/api/ai/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          workflow: 'engagement_reply',
          prompt: `Reply warmly and concisely to this ${selected.provider} comment on our post.`,
          existingComment: commentText,
          platform: selected.provider,
          language: 'en',
          count: 3,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setNotice({ tone: 'danger', text: data.error?.message ?? 'Could not generate AI replies.' });
        return;
      }
      const replies = Array.isArray(data.generation?.output?.replies)
        ? (data.generation.output.replies as ReplySuggestion[])
        : [];
      setSuggestions(replies);
      if (replies[0]?.text && !replyText.trim()) {
        setReplyText(replies[0].text);
      }
    } catch {
      setNotice({ tone: 'danger', text: 'Unable to reach AI endpoint.' });
    } finally {
      setSuggesting(false);
    }
  };

  const handleSendReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected || !replyText.trim()) return;
    setSendingReply(true);
    setNotice(null);
    try {
      const res = await fetch(`/api/inbox/${selected.id}/reply`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: replyText.trim() }),
      });
      const data = await res.json();
      if (!res.ok) {
        setNotice({ tone: 'danger', text: data.error?.message ?? 'Failed to post reply.' });
        return;
      }
      setReplyText('');
      setSuggestions([]);
      setNotice({ tone: 'success', text: `Reply posted to ${selected.provider}.` });
      setMediaLoadError(false);
      setVideoLoadError(false);
      setTryPlayVideo(false);
      await loadInbox();
    } catch {
      setNotice({ tone: 'danger', text: 'Unable to reach server.' });
    } finally {
      setSendingReply(false);
    }
  };

  const handleStatusChange = async (status: 'open' | 'pending' | 'resolved') => {
    if (!selected) return;
    const res = await fetch(`/api/inbox/${selected.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status }),
    });
    if (res.ok) {
      setMediaLoadError(false);
      setVideoLoadError(false);
      setTryPlayVideo(false);
      await loadInbox();
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Social Inbox"
        description="See who commented on your Facebook Page posts, generate Gemini AI reply suggestions, and reply directly after human review."
        actions={
          <Button loading={syncing} onClick={() => void handleSync()}>
            <RefreshCw className="h-4 w-4" /> Sync Comments
          </Button>
        }
      />

      {notice && <Alert tone={notice.tone}>{notice.text}</Alert>}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-muted" />
            <Input
              className="w-56 pl-8"
              placeholder="Search user or comment..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>
          <Select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="w-36">
            <option value="all">All statuses</option>
            <option value="open">Open</option>
            <option value="pending">Pending</option>
            <option value="resolved">Resolved</option>
          </Select>
        </div>

        <div className="flex items-center gap-2 text-xs text-muted">
          <Badge tone="neutral">{counts.total} total</Badge>
          <Badge tone="warning">{counts.open} open</Badge>
          <Badge tone="success">{counts.resolved} resolved</Badge>
        </div>
      </div>

      {loading ? (
        <LoadingBlock label="Loading comments..." />
      ) : threads.length === 0 ? (
        <Card className="p-6">
          <EmptyState
            icon={<Inbox className="h-5 w-5" />}
            title="No comments synced yet"
            description="Click Sync Comments to fetch real comments from your connected Facebook Pages (requires pages_read_engagement permission)."
            action={
              <div className="flex flex-wrap items-center justify-center gap-2">
                <Button size="sm" loading={syncing} onClick={() => void handleSync()}>
                  <RefreshCw className="h-3.5 w-3.5" /> Sync Comments
                </Button>
                <Link href="/accounts">
                  <Button size="sm" variant="outline">Manage Accounts</Button>
                </Link>
              </div>
            }
          />
        </Card>
      ) : (
        <div className="grid gap-5 lg:grid-cols-12">
          {/* Comment list */}
          <Card className="lg:col-span-4 divide-y divide-line overflow-hidden max-h-[720px] overflow-y-auto">
            {threads.map((t) => {
              const active = t.id === selected?.id;
              const thumb = t.postThumbnailUrl || t.postMediaUrl;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setSelectedId(t.id)}
                  className={`w-full text-left p-3.5 transition-colors hover:bg-slate-50 ${
                    active ? 'bg-brand-50/60 border-l-2 border-l-brand-600' : ''
                  }`}
                >
                  <div className="flex items-start gap-2.5">
                    {thumb ? (
                      /* eslint-disable-next-line @next/next/no-img-element */
                      <img
                        src={thumb}
                        alt=""
                        referrerPolicy="no-referrer"
                        className="h-10 w-10 shrink-0 rounded-lg object-cover border border-line bg-slate-100"
                      />
                    ) : (
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-line bg-slate-100 text-muted">
                        <ImageIcon className="h-4 w-4" />
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-xs font-semibold text-ink">
                          {t.participantName}
                        </span>
                        <Badge
                          tone={
                            t.status === 'resolved'
                              ? 'success'
                              : t.status === 'pending'
                                ? 'brand'
                                : 'warning'
                          }
                        >
                          {t.status}
                        </Badge>
                      </div>
                      <p className="mt-0.5 line-clamp-2 text-xs text-slate-700">{t.lastMessagePreview}</p>
                      <div className="mt-1.5 flex items-center justify-between gap-2 text-[10px] text-muted">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <PlatformPill provider={t.provider} size="xs" />
                          <span className="truncate">{t.accountName}</span>
                        </div>
                        <span className="shrink-0 tabular-nums">
                          {formatDateInTz(t.lastMessageAt, activeWorkspace?.timezone, {
                            year: undefined,
                          })}
                        </span>
                      </div>
                    </div>
                  </div>
                </button>
              );
            })}
          </Card>

          {/* Detail + Side-by-Side Post Preview */}
          <div className="lg:col-span-8">
            {!selected ? (
              <Card className="p-5">
                <p className="py-16 text-center text-xs text-muted">
                  Select a comment on the left to inspect and reply.
                </p>
              </Card>
            ) : (
              <div className={`grid gap-5 ${showPreview ? 'xl:grid-cols-12' : 'grid-cols-1'}`}>
                {/* Thread & Reply Pane */}
                <Card className={`${showPreview ? 'xl:col-span-7' : ''} p-5 flex flex-col gap-4`}>
                  <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line pb-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <h2 className="text-sm font-semibold text-ink">{selected.participantName}</h2>
                        <PlatformPill provider={selected.provider} size="xs" />
                      </div>
                      <p className="mt-1 text-xs text-muted">
                        On {selected.accountName}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => setShowPreview((prev) => !prev)}
                      >
                        {showPreview ? (
                          <>
                            <EyeOff className="h-3.5 w-3.5" /> Hide Preview
                          </>
                        ) : (
                          <>
                            <Eye className="h-3.5 w-3.5" /> Show Preview
                          </>
                        )}
                      </Button>
                      {selected.postPermalink && (
                        <a
                          href={selected.postPermalink}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex h-8 items-center gap-1 rounded-lg border border-line px-2.5 text-xs font-medium text-ink hover:bg-slate-50"
                        >
                          <ExternalLink className="h-3.5 w-3.5" /> Open Post
                        </a>
                      )}
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() =>
                          void handleStatusChange(selected.status === 'resolved' ? 'open' : 'resolved')
                        }
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        {selected.status === 'resolved' ? 'Reopen' : 'Resolve'}
                      </Button>
                    </div>
                  </div>

                  {/* Messages */}
                  <div className="space-y-3 max-h-[320px] overflow-y-auto pr-1">
                    {selected.messages.map((m) => (
                      <div
                        key={m.externalId}
                        className={`rounded-xl border p-3 text-xs ${
                          m.fromAccount
                            ? 'ml-8 border-brand-100 bg-brand-50/50'
                            : 'border-line bg-slate-50/70'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 mb-1">
                          <span className="font-semibold text-ink flex items-center gap-1.5">
                            <MessageSquare className="h-3 w-3 text-muted" />
                            {m.authorName}
                            {m.fromAccount && <Badge tone="brand">You</Badge>}
                          </span>
                          <span className="text-[10px] text-muted tabular-nums">
                            {formatDateInTz(m.timestamp, activeWorkspace?.timezone)}
                          </span>
                        </div>
                        <p className="text-slate-800 whitespace-pre-wrap leading-relaxed">{m.text}</p>
                      </div>
                    ))}
                  </div>

                  {/* AI suggestions & Reply */}
                  <div className="border-t border-line pt-4 space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-ink">Reply publicly</span>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        loading={suggesting}
                        onClick={() => void handleSuggestReplies()}
                      >
                        <Sparkles className="h-3.5 w-3.5 text-brand-600" />
                        Suggest with Gemini AI
                      </Button>
                    </div>

                    {suggestions.length > 0 && (
                      <div className="flex flex-wrap gap-2">
                        {suggestions.map((s, idx) => (
                          <button
                            key={idx}
                            type="button"
                            onClick={() => setReplyText(s.text ?? '')}
                            className="rounded-lg border border-brand-200 bg-brand-50/60 px-2.5 py-1.5 text-left text-[11px] text-brand-800 hover:bg-brand-100"
                          >
                            {s.tone ? <strong>{s.tone}: </strong> : null}
                            {(s.text ?? '').slice(0, 90)}
                          </button>
                        ))}
                      </div>
                    )}

                    <form onSubmit={(e) => void handleSendReply(e)} className="space-y-2.5">
                      <Textarea
                        rows={3}
                        required
                        placeholder={`Write a reply to ${selected.participantName}...`}
                        value={replyText}
                        onChange={(e) => setReplyText(e.target.value)}
                      />
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] text-muted">
                          Human approval required. Uses <code>pages_manage_engagement</code>.
                        </span>
                        <Button type="submit" size="sm" loading={sendingReply}>
                          <Send className="h-3.5 w-3.5" /> Send Reply
                        </Button>
                      </div>
                    </form>
                  </div>
                </Card>

                {/* Post Preview Side Card */}
                {showPreview && (
                  <Card className="xl:col-span-5 overflow-hidden flex flex-col self-start">
                    <div className="flex items-center justify-between gap-2 border-b border-line px-4 py-3">
                      <div className="min-w-0">
                        <p className="truncate text-xs font-semibold text-ink">
                          {selected.accountUsername ? `@${selected.accountUsername}` : selected.accountName}
                        </p>
                        <p className="text-[10px] text-muted">
                          Facebook post preview
                        </p>
                      </div>
                      {selected.postMediaType && (
                        <Badge tone="neutral">{selected.postMediaType.replace(/_/g, ' ')}</Badge>
                      )}
                    </div>

                    <div className="bg-slate-950/5 flex flex-col items-center justify-center">
                      {(() => {
                        const isVideo =
                          selected.postMediaType === 'VIDEO' || selected.postMediaType === 'REELS';
                        const thumbUrl = selected.postThumbnailUrl || (!isVideo ? selected.postMediaUrl : null);

                        if (isVideo && tryPlayVideo && !videoLoadError && selected.postMediaUrl) {
                          return (
                            <video
                              key={selected.externalPostId ?? selected.id}
                              src={`/api/inbox/${selected.id}/media`}
                              poster={thumbUrl ?? undefined}
                              controls
                              autoPlay
                              playsInline
                              preload="auto"
                              onError={() => {
                                setVideoLoadError(true);
                                setTryPlayVideo(false);
                              }}
                              className="max-h-[420px] w-full bg-black object-contain"
                            />
                          );
                        }

                        if (!mediaLoadError && thumbUrl) {
                          return (
                            <div className="relative w-full">
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img
                                src={thumbUrl}
                                alt={selected.postCaption || 'Post preview'}
                                referrerPolicy="no-referrer"
                                onError={() => setMediaLoadError(true)}
                                className="max-h-[420px] w-full object-contain bg-slate-100"
                              />
                              {isVideo && selected.postMediaUrl && !videoLoadError && (
                                <button
                                  type="button"
                                  onClick={() => setTryPlayVideo(true)}
                                  className="absolute inset-0 flex items-center justify-center bg-black/20 hover:bg-black/30 transition-colors"
                                  title="Play video preview"
                                >
                                  <span className="flex h-12 w-12 items-center justify-center rounded-full bg-white/90 text-ink shadow-md">
                                    <Play className="h-5 w-5 fill-current ml-0.5" />
                                  </span>
                                </button>
                              )}
                              {isVideo && (videoLoadError || !selected.postMediaUrl) && selected.postPermalink && (
                                <div className="flex items-center justify-between gap-2 bg-slate-900/85 px-3 py-2 text-[11px] text-white">
                                  <span>Inline stream unavailable</span>
                                  <a
                                    href={selected.postPermalink}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="font-semibold underline hover:text-pink-200"
                                  >
                                    Watch on Facebook
                                  </a>
                                </div>
                              )}
                            </div>
                          );
                        }

                        return (
                          <div className="flex flex-col items-center justify-center gap-2 px-5 py-12 text-center text-xs text-muted">
                            <ImageIcon className="h-6 w-6 opacity-60" />
                            <p>
                              {mediaLoadError
                                ? 'Media link expired — click Sync Comments to refresh the preview.'
                                : 'Click Sync Comments to load the media preview for this post.'}
                            </p>
                          </div>
                        );
                      })()}
                    </div>

                    <div className="p-4 space-y-2.5 text-xs">
                      {(selected.postLikeCount !== null || selected.postCommentsCount !== null) && (
                        <div className="flex items-center gap-4 text-[11px] font-medium text-ink tabular-nums">
                          {selected.postLikeCount !== null && (
                            <span className="inline-flex items-center gap-1">
                              <Heart className="h-3.5 w-3.5 text-pink-500" />
                              {selected.postLikeCount} likes
                            </span>
                          )}
                          {selected.postCommentsCount !== null && (
                            <span className="inline-flex items-center gap-1">
                              <MessageSquare className="h-3.5 w-3.5 text-slate-500" />
                              {selected.postCommentsCount} comments
                            </span>
                          )}
                        </div>
                      )}

                      {selected.postCaption && (
                        <p className="text-xs text-slate-700 whitespace-pre-wrap leading-relaxed max-h-40 overflow-y-auto">
                          <span className="font-semibold text-ink mr-1.5">
                            {selected.accountUsername || selected.accountName}
                          </span>
                          {selected.postCaption}
                        </p>
                      )}

                      <div className="flex items-center justify-between gap-2 pt-2 border-t border-line">
                        <span className="text-[10px] text-muted tabular-nums">
                          {selected.postPublishedAt
                            ? formatDateInTz(selected.postPublishedAt, activeWorkspace?.timezone)
                            : 'Published date unavailable'}
                        </span>
                        {selected.postPermalink && (
                          <a
                            href={selected.postPermalink}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 text-[11px] font-medium text-brand-600 hover:underline"
                          >
                            Open live post <ExternalLink className="h-3 w-3" />
                          </a>
                        )}
                      </div>
                    </div>
                  </Card>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
