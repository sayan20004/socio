'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Clock, ExternalLink, RefreshCw, RotateCcw, XCircle } from 'lucide-react';
import { useWorkspace } from '@/components/workspace-context';
import { PlatformPill } from '@/components/brand/logo';
import {
  Alert,
  Badge,
  Button,
  Card,
  EmptyState,
  LoadingBlock,
  PageHeader,
  Select,
} from '@/components/ui/primitives';
import { formatDateInTz, getStatusMeta } from '@/lib/utils';

interface QueueItem {
  id: string;
  postId: string;
  postTitle: string | null;
  captionPreview: string;
  accountName: string;
  provider: 'facebook' | 'instagram';
  status: string;
  scheduledAt: string | null;
  publishedAt: string | null;
  timezone: string;
  attemptCount: number;
  providerPostId: string | null;
  providerPermalink: string | null;
  normalizedError: { code: string; message: string; classification: string } | null;
  job: { id: string; status: string; attemptCount: number; maxAttempts: number; errorClass: string | null } | null;
}

export default function PublishingQueuePage() {
  const { activeWorkspace, system } = useWorkspace();
  const [items, setItems] = useState<QueueItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState('all');
  const [worker, setWorker] = useState<{ online: boolean; lastSeenAt: string | null }>({
    online: false,
    lastSeenAt: null,
  });
  const [notice, setNotice] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);

  useEffect(() => {
    if (system?.queue) {
      setWorker({
        online: Boolean(system.queue.workerOnline),
        lastSeenAt: system.queue.workerLastSeenAt ?? null,
      });
    }
  }, [system?.queue]);

  const loadQueue = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      try {
        const params = new URLSearchParams();
        if (statusFilter !== 'all') params.set('status', statusFilter);
        params.set('provider', 'facebook');
        const res = await fetch(`/api/queue?${params.toString()}`, { cache: 'no-store' });
        if (res.ok) {
          const json = await res.json();
          setItems(json.items ?? []);
          if (json.worker) {
            setWorker({
              online: Boolean(json.worker.online),
              lastSeenAt: json.worker.lastSeenAt ?? null,
            });
          }
        }
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [statusFilter]
  );

  useEffect(() => {
    if (activeWorkspace?.id) void loadQueue();
  }, [activeWorkspace?.id, loadQueue]);

  useEffect(() => {
    const hasPendingNow = items.some(
      (item) =>
        item.status === 'publishing' ||
        (item.status === 'scheduled' &&
          item.scheduledAt &&
          new Date(item.scheduledAt).getTime() <= Date.now())
    );
    if (!activeWorkspace?.id || !hasPendingNow) return;
    const timer = setInterval(() => {
      void loadQueue(true);
    }, 4000);
    return () => clearInterval(timer);
  }, [activeWorkspace?.id, items, loadQueue]);

  const handleAction = async (postId: string, targetId: string, action: 'cancel' | 'retry') => {
    setNotice(null);
    const res = await fetch(`/api/posts/${postId}/${action}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ targetIds: [targetId] }),
    });
    const data = await res.json();
    if (!res.ok) {
      setNotice({ tone: 'danger', text: data.error?.message ?? `${action} failed.` });
      return;
    }
    setNotice({ tone: 'success', text: `Target ${action === 'cancel' ? 'cancelled' : 'queued for retry'}.` });
    void loadQueue();
  };

  return (
    <div>
      <PageHeader
        title="Publishing Queue"
        description="Independent target status per social account. Partial failures are never concealed."
        actions={
          <>
            <Select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="w-40">
              <option value="all">All statuses</option>
              <option value="draft">Draft</option>
              <option value="scheduled">Scheduled</option>
              <option value="publishing">Publishing</option>
              <option value="published">Published</option>
              <option value="failed">Failed</option>
              <option value="needs_reconciliation">Needs Review</option>
              <option value="cancelled">Cancelled</option>
            </Select>
            <Button variant="outline" size="sm" onClick={() => void loadQueue()}>
              <RefreshCw className="h-3.5 w-3.5" /> Refresh
            </Button>
          </>
        }
      />

      {(!system?.database.connected || !worker.online) && !loading && (
        <Alert tone="warning" className="mb-5">
          Publishing service is temporarily offline. Scheduled posts will send automatically once it is back online.
        </Alert>
      )}

      {notice && (
        <Alert tone={notice.tone} className="mb-4">
          {notice.text}
        </Alert>
      )}

      {loading ? (
        <LoadingBlock label="Loading queue..." />
      ) : items.length === 0 ? (
        <EmptyState
          icon={<Clock className="h-5 w-5" />}
          title="No publishing targets found"
          description="Create a post and select a connected Facebook Page to see it tracked here."
          action={
            <Link href="/posts/new">
              <Button size="sm">Create Post</Button>
            </Link>
          }
        />
      ) : (
        <Card className="overflow-x-auto">
          <table className="w-full min-w-[780px] text-left text-xs">
            <thead className="border-b border-line bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-muted">
              <tr>
                <th className="px-4 py-3">Post</th>
                <th className="px-4 py-3">Account</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Scheduled / Published</th>
                <th className="px-4 py-3">Attempts</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {items.map((item) => {
                const meta = getStatusMeta(item.status);
                return (
                  <tr key={item.id} className="hover:bg-slate-50/70 align-top">
                    <td className="px-4 py-3 max-w-xs">
                      <Link href={`/posts/${item.postId}`} className="font-semibold text-ink hover:text-brand-600">
                        {item.postTitle || item.captionPreview || 'Untitled'}
                      </Link>
                      {item.normalizedError && (
                        <p className="mt-1 rounded bg-rose-50 px-2 py-1 text-[11px] text-rose-700">
                          {item.normalizedError.message}
                        </p>
                      )}
                      {item.providerPostId && (
                        <p className="mt-1 text-[10px] text-emerald-700">
                          Provider ID: {item.providerPostId}
                        </p>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <p className="font-medium text-ink">{item.accountName}</p>
                      <div className="mt-1">
                        <PlatformPill provider={item.provider} size="xs" />
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <Badge tone={meta.tone}>{meta.label}</Badge>
                    </td>
                    <td className="px-4 py-3 text-muted tabular-nums">
                      {item.publishedAt
                        ? formatDateInTz(item.publishedAt, activeWorkspace?.timezone)
                        : formatDateInTz(item.scheduledAt, activeWorkspace?.timezone)}
                    </td>
                    <td className="px-4 py-3 tabular-nums text-muted">
                      {item.attemptCount}
                      {item.job ? ` / ${item.job.maxAttempts}` : ''}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        {item.providerPermalink && (
                          <a
                            href={item.providerPermalink}
                            target="_blank"
                            rel="noreferrer"
                            className="rounded-lg border border-line p-1.5 text-muted hover:text-ink"
                            title="Open live post"
                          >
                            <ExternalLink className="h-3.5 w-3.5" />
                          </a>
                        )}
                        {['scheduled', 'pending_approval'].includes(item.status) && (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => void handleAction(item.postId, item.id, 'cancel')}
                          >
                            <XCircle className="h-3.5 w-3.5" /> Cancel
                          </Button>
                        )}
                        {['failed', 'cancelled'].includes(item.status) && (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => void handleAction(item.postId, item.id, 'retry')}
                          >
                            <RotateCcw className="h-3.5 w-3.5" /> Retry
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Card>
      )}
    </div>
  );
}
