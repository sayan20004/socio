'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { BarChart3, RefreshCw, Sparkles } from 'lucide-react';
import { useWorkspace } from '@/components/workspace-context';
import { PlatformPill } from '@/components/brand/logo';
import {
  Alert,
  Button,
  Card,
  EmptyState,
  LoadingBlock,
  PageHeader,
  Select,
} from '@/components/ui/primitives';
import { formatDateInTz, formatNullableMetric } from '@/lib/utils';

interface AnalyticsResponse {
  rangeDays: number;
  totals: {
    reach: number | null;
    engagement: number | null;
    followers: number | null;
    profileVisits: number | null;
    hasAnySnapshot: boolean;
  };
  accountComparison: Array<{
    id: string;
    accountName: string;
    provider: 'facebook' | 'instagram';
    status: string;
    reach: number | null;
    engagement: number | null;
    followers: number | null;
    collectedAt: string | null;
    notes: string | null;
  }>;
  postPerformance: Array<{
    targetId: string;
    postId: string;
    title: string;
    provider: 'facebook' | 'instagram';
    accountName: string;
    publishedAt: string | null;
    reach: number | null;
    engagement: number | null;
    likes: number | null;
    comments: number | null;
    shares: number | null;
    saves: number | null;
  }>;
  trend: Array<{ date: string; reach: number | null; engagement: number | null }>;
}

export default function AnalyticsPage() {
  const { activeWorkspace } = useWorkspace();
  const [rangeDays, setRangeDays] = useState('30');
  const [data, setData] = useState<AnalyticsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [notice, setNotice] = useState<{ tone: 'success' | 'danger' | 'warning'; text: string } | null>(null);

  const loadAnalytics = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/analytics?rangeDays=${rangeDays}`);
      if (res.ok) {
        setData(await res.json());
      }
    } finally {
      setLoading(false);
    }
  }, [rangeDays]);

  useEffect(() => {
    if (activeWorkspace?.id) void loadAnalytics();
  }, [activeWorkspace?.id, loadAnalytics]);

  const handleSync = useCallback(async () => {
    setSyncing(true);
    setNotice(null);
    try {
      const res = await fetch('/api/analytics/sync', { method: 'POST' });
      const json = await res.json();
      if (!res.ok) {
        setNotice({ tone: 'danger', text: json.error?.message ?? 'Sync failed.' });
        return;
      }
      if (json.queued) {
        setNotice({ tone: 'success', text: json.message });
      } else if (json.errors?.length) {
        setNotice({ tone: 'warning', text: json.errors.join(' | ') });
      } else {
        setNotice({
          tone: 'success',
          text: `Synced ${json.syncedAccounts ?? 0} account(s) and ${json.syncedPosts ?? 0} post(s).`,
        });
      }
      void loadAnalytics();
    } catch {
      setNotice({ tone: 'danger', text: 'Could not sync insights. Try again.' });
    } finally {
      setSyncing(false);
    }
  }, [loadAnalytics]);

  useEffect(() => {
    if (!activeWorkspace?.id) return;
    const url = new URL(window.location.href);
    if (url.searchParams.get('platform') !== 'instagram' || !url.searchParams.get('connected')) return;

    url.searchParams.delete('platform');
    url.searchParams.delete('connected');
    window.history.replaceState(null, '', url);
    void handleSync();
  }, [activeWorkspace?.id, handleSync]);

  return (
    <div>
      <PageHeader
        title="Analytics & Reporting"
        description="Displays verified snapshots collected from Meta Graph API. Unavailable metrics are shown as 'Not available', never fabricated or treated as zero."
        actions={
          <>
            <Select value={rangeDays} onChange={(e) => setRangeDays(e.target.value)} className="w-36">
              <option value="7">Last 7 days</option>
              <option value="30">Last 30 days</option>
              <option value="90">Last 90 days</option>
            </Select>
            <Button variant="outline" loading={syncing} onClick={() => void handleSync()}>
              <RefreshCw className="h-3.5 w-3.5" /> Sync Insights
            </Button>
            <Link href="/ai-studio">
              <Button variant="outline">
                <Sparkles className="h-3.5 w-3.5 text-brand-600" /> AI Insights
              </Button>
            </Link>
          </>
        }
      />

      {notice && (
        <Alert tone={notice.tone} className="mb-5">
          {notice.text}
        </Alert>
      )}

      {loading || !data ? (
        <LoadingBlock label="Loading analytics..." />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4 mb-6">
            {[
              { label: 'Total Reach', value: data.totals.reach },
              { label: 'Engagement', value: data.totals.engagement },
              { label: 'Followers', value: data.totals.followers },
              { label: 'Profile Visits', value: data.totals.profileVisits },
            ].map((k) => (
              <Card key={k.label} className="p-5">
                <p className="text-xs font-medium text-muted">{k.label}</p>
                <p className="mt-2 text-2xl font-semibold text-ink tabular-nums">
                  {formatNullableMetric(k.value)}
                </p>
              </Card>
            ))}
          </div>

          {!data.totals.hasAnySnapshot ? (
            <EmptyState
              icon={<BarChart3 className="h-5 w-5" />}
              title="No analytics snapshots collected yet"
              description="Connect an eligible Facebook Page or Instagram Professional account with insights permissions, publish posts, and click Sync Insights to collect real performance data."
              action={
                <Link href="/accounts">
                  <Button size="sm">Manage Connected Accounts</Button>
                </Link>
              }
            />
          ) : (
            <div className="space-y-6">
              <Card className="p-5">
                <h2 className="text-sm font-semibold text-ink mb-4">Collected Reach & Engagement Trend</h2>
                <div className="h-72">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={data.trend}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                      <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                      <YAxis tick={{ fontSize: 11 }} />
                      <Tooltip />
                      <Bar dataKey="reach" name="Reach" fill="#4F46E5" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="engagement" name="Engagement" fill="#10B981" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </Card>

              <Card className="overflow-x-auto">
                <div className="border-b border-line px-5 py-3">
                  <h2 className="text-sm font-semibold text-ink">Post Performance</h2>
                </div>
                <table className="w-full min-w-[700px] text-left text-xs">
                  <thead className="bg-slate-50 border-b border-line text-[11px] text-muted uppercase">
                    <tr>
                      <th className="px-4 py-2.5">Post</th>
                      <th className="px-4 py-2.5">Account</th>
                      <th className="px-4 py-2.5">Reach</th>
                      <th className="px-4 py-2.5">Engagement</th>
                      <th className="px-4 py-2.5">Likes</th>
                      <th className="px-4 py-2.5">Comments</th>
                      <th className="px-4 py-2.5">Published</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {data.postPerformance.map((row) => (
                      <tr key={row.targetId}>
                        <td className="px-4 py-3 font-medium text-ink">{row.title}</td>
                        <td className="px-4 py-3">
                          <PlatformPill provider={row.provider} size="xs" />
                        </td>
                        <td className="px-4 py-3 tabular-nums">{formatNullableMetric(row.reach)}</td>
                        <td className="px-4 py-3 tabular-nums">{formatNullableMetric(row.engagement)}</td>
                        <td className="px-4 py-3 tabular-nums">{formatNullableMetric(row.likes)}</td>
                        <td className="px-4 py-3 tabular-nums">{formatNullableMetric(row.comments)}</td>
                        <td className="px-4 py-3 text-muted">
                          {formatDateInTz(row.publishedAt, activeWorkspace?.timezone)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </Card>
            </div>
          )}
        </>
      )}
    </div>
  );
}
