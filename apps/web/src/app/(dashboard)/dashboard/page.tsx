'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowRight,
  CalendarDays,
  CheckCircle2,
  Clock,
  FileText,
  Link2,
  PenSquare,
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
  LoadingBlock,
  PageHeader,
} from '@/components/ui/primitives';
import { formatDateInTz, getStatusMeta } from '@/lib/utils';

interface OverviewData {
  stats: {
    connectedAccounts: number;
    draftCount: number;
    scheduledCount: number;
    publishedCount: number;
    failedCount: number;
    pendingApprovals: number;
    aiGenerationsThisMonth: number;
  };
  upcomingTargets: Array<{
    id: string;
    postId: string;
    title: string;
    provider: 'facebook' | 'instagram';
    accountName: string;
    status: string;
    scheduledAt: string | null;
  }>;
  recentOutcomes: Array<{
    id: string;
    postId: string;
    title: string;
    provider: 'facebook' | 'instagram';
    accountName: string;
    status: string;
    publishedAt: string | null;
    errorMessage: string | null;
  }>;
  recentGenerations: Array<{
    id: string;
    workflow: string;
    provider: string;
    language: string;
    inputPrompt: string;
    isDevelopmentTemplate: boolean;
    createdAt: string;
  }>;
}

export default function DashboardOverviewPage() {
  const { activeWorkspace, system } = useWorkspace();
  const [data, setData] = useState<OverviewData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!activeWorkspace?.id) return;
    setLoading(true);
    fetch('/api/dashboard/overview')
      .then(async (res) => {
        const json = await res.json();
        if (!res.ok) throw new Error(json.error?.message ?? 'Failed to load overview.');
        setData(json);
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'Load error'))
      .finally(() => setLoading(false));
  }, [activeWorkspace?.id]);

  if (loading) return <LoadingBlock label="Loading overview..." />;
  if (error || !data) {
    return <Alert tone="danger">{error ?? 'Unable to load dashboard overview.'}</Alert>;
  }

  const kpis = [
    { label: 'Connected Accounts', value: data.stats.connectedAccounts, icon: Link2, href: '/accounts' },
    { label: 'Drafts', value: data.stats.draftCount, icon: FileText, href: '/posts/new' },
    { label: 'Scheduled Targets', value: data.stats.scheduledCount, icon: CalendarDays, href: '/calendar' },
    { label: 'Published', value: data.stats.publishedCount, icon: CheckCircle2, href: '/queue' },
    { label: 'Failed / Review', value: data.stats.failedCount, icon: AlertTriangle, href: '/queue' },
    { label: 'AI Runs (Month)', value: data.stats.aiGenerationsThisMonth, icon: Sparkles, href: '/ai-studio' },
  ];

  return (
    <div>
      <PageHeader
        title={`Welcome back — ${activeWorkspace?.name ?? 'Workspace'}`}
        description={`Timezone: ${activeWorkspace?.timezone ?? 'UTC'} • Role: ${activeWorkspace?.role ?? 'member'}`}
        actions={
          <>
            <Link href="/ai-studio">
              <Button variant="outline">
                <Sparkles className="h-4 w-4 text-brand-600" />
                AI Studio
              </Button>
            </Link>
            <Link href="/posts/new">
              <Button>
                <PenSquare className="h-4 w-4" />
                Create Post
              </Button>
            </Link>
          </>
        }
      />

      {/* Setup Honesty Banners */}
      <div className="mb-6 space-y-2.5">
        {!system?.meta.configured && (
          <Alert tone="warning" title="Meta API credentials not configured">
            Configure <code>META_APP_ID</code> and <code>META_APP_SECRET</code> to enable live
            Facebook Page and Instagram Professional OAuth connections and publishing.{' '}
            <Link href="/accounts" className="font-semibold underline">
              View setup details
            </Link>
          </Alert>
        )}
      </div>

      {/* KPI Row */}
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6 mb-6">
        {kpis.map((k) => {
          const Icon = k.icon;
          return (
            <Link key={k.label} href={k.href} className="group">
              <Card className="p-4 transition-colors hover:border-brand-300">
                <div className="flex items-center justify-between mb-2">
                  <Icon className="h-4 w-4 text-slate-400 group-hover:text-brand-600" />
                  <ArrowRight className="h-3 w-3 text-slate-300 group-hover:text-brand-600" />
                </div>
                <p className="text-2xl font-semibold tracking-tight text-ink tabular-nums">
                  {k.value}
                </p>
                <p className="mt-0.5 text-[11px] font-medium text-muted">{k.label}</p>
              </Card>
            </Link>
          );
        })}
      </div>

      {/* Upcoming + Outcomes */}
      <div className="grid gap-6 lg:grid-cols-2">
        <Card className="p-5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-sm font-semibold text-ink">Upcoming Scheduled Posts</h2>
            <Link href="/calendar" className="text-xs font-medium text-brand-600 hover:underline">
              Open calendar
            </Link>
          </div>
          {data.upcomingTargets.length === 0 ? (
            <EmptyState
              icon={<Clock className="h-5 w-5" />}
              title="No posts scheduled"
              description="Draft a post and pick a target time in your workspace timezone."
              action={
                <Link href="/posts/new">
                  <Button size="sm">Create Post</Button>
                </Link>
              }
            />
          ) : (
            <div className="divide-y divide-line">
              {data.upcomingTargets.map((item) => (
                <Link
                  key={item.id}
                  href={`/posts/${item.postId}`}
                  className="flex items-center justify-between gap-3 py-3 hover:bg-slate-50 -mx-2 px-2 rounded-lg"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-ink">{item.title}</p>
                    <div className="mt-1 flex items-center gap-2">
                      <PlatformPill provider={item.provider} size="xs" />
                      <span className="text-xs text-muted truncate">{item.accountName}</span>
                    </div>
                  </div>
                  <span className="text-xs font-medium text-slate-600 whitespace-nowrap tabular-nums">
                    {formatDateInTz(item.scheduledAt, activeWorkspace?.timezone)}
                  </span>
                </Link>
              ))}
            </div>
          )}
        </Card>

        <Card className="p-5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-sm font-semibold text-ink">Recent Publishing Outcomes</h2>
            <Link href="/queue" className="text-xs font-medium text-brand-600 hover:underline">
              View queue
            </Link>
          </div>
          {data.recentOutcomes.length === 0 ? (
            <EmptyState
              icon={<CheckCircle2 className="h-5 w-5" />}
              title="No publishing activity yet"
              description="Real publish outcomes from Facebook Pages and Instagram will appear here independently per account."
            />
          ) : (
            <div className="divide-y divide-line">
              {data.recentOutcomes.map((item) => {
                const meta = getStatusMeta(item.status);
                return (
                  <div key={item.id} className="py-3">
                    <div className="flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-ink">{item.title}</p>
                        <div className="mt-1 flex items-center gap-2">
                          <PlatformPill provider={item.provider} size="xs" />
                          <span className="text-xs text-muted truncate">{item.accountName}</span>
                        </div>
                      </div>
                      <Badge tone={meta.tone}>{meta.label}</Badge>
                    </div>
                    {item.errorMessage && (
                      <p className="mt-1.5 rounded-md bg-rose-50 px-2.5 py-1.5 text-[11px] text-rose-700">
                        {item.errorMessage}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </Card>
      </div>

      {/* Recent AI Runs */}
      <Card className="mt-6 p-5">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-sm font-semibold text-ink">Recent AI Generations</h2>
          <Link href="/ai-studio" className="text-xs font-medium text-brand-600 hover:underline">
            Open AI Studio
          </Link>
        </div>
        {data.recentGenerations.length === 0 ? (
          <p className="text-xs text-muted">
            No AI content generated yet. Configure your Brand Profile and run captions, hashtags, or
            content calendars inside AI Studio.
          </p>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {data.recentGenerations.map((g) => (
              <div key={g.id} className="rounded-xl border border-line bg-slate-50/70 p-3.5">
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <Badge tone="brand">{g.workflow.replace(/_/g, ' ')}</Badge>
                  <span className="text-[10px] uppercase text-slate-500">{g.language}</span>
                </div>
                <p className="line-clamp-2 text-xs text-ink font-medium">{g.inputPrompt}</p>
                <div className="mt-2 flex items-center justify-between text-[10px] text-muted">
                  <span>{g.isDevelopmentTemplate ? 'Dev template' : g.provider}</span>
                  <span>{formatDateInTz(g.createdAt, activeWorkspace?.timezone, { year: undefined })}</span>
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
