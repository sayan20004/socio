'use client';

import React, { useEffect, useState } from 'react';
import { CreditCard } from 'lucide-react';
import { useWorkspace } from '@/components/workspace-context';
import { Alert, Badge, Card, LoadingBlock, PageHeader } from '@/components/ui/primitives';
import { formatBytes } from '@/lib/utils';

interface UsageResponse {
  period: string;
  subscription: {
    planCode: string;
    status: string;
    billingProvider: string;
    limits: {
      maxSocialAccounts: number;
      maxMonthlyAiGenerations: number;
      maxTeamMembers: number;
      maxStorageBytes: number;
    };
  };
  usage: {
    aiGenerations: number;
    aiTokens: number;
    aiImages: number;
    postsPublished: number;
    storageBytes: number;
    connectedAccounts: number;
    teamMembers: number;
  };
}

export default function BillingPage() {
  const { activeWorkspace } = useWorkspace();
  const [data, setData] = useState<UsageResponse | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!activeWorkspace?.id) return;
    fetch('/api/billing/usage')
      .then(async (res) => {
        if (res.ok) setData(await res.json());
      })
      .finally(() => setLoading(false));
  }, [activeWorkspace?.id]);

  if (loading || !data) return <LoadingBlock label="Loading usage metrics..." />;

  const meters = [
    {
      label: 'AI Generations (Monthly)',
      used: data.usage.aiGenerations,
      limit: data.subscription.limits.maxMonthlyAiGenerations,
      display: `${data.usage.aiGenerations} / ${data.subscription.limits.maxMonthlyAiGenerations}`,
    },
    {
      label: 'Connected Accounts',
      used: data.usage.connectedAccounts,
      limit: data.subscription.limits.maxSocialAccounts,
      display: `${data.usage.connectedAccounts} / ${data.subscription.limits.maxSocialAccounts}`,
    },
    {
      label: 'Team Members',
      used: data.usage.teamMembers,
      limit: data.subscription.limits.maxTeamMembers,
      display: `${data.usage.teamMembers} / ${data.subscription.limits.maxTeamMembers}`,
    },
    {
      label: 'Media Storage',
      used: data.usage.storageBytes,
      limit: data.subscription.limits.maxStorageBytes,
      display: `${formatBytes(data.usage.storageBytes)} / ${formatBytes(data.subscription.limits.maxStorageBytes)}`,
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Billing & Usage"
        description={`Metered workspace usage for billing period ${data.period}.`}
      />

      <Alert tone="info">
        Current plan: <strong>{data.subscription.planCode.replace('_', ' ')}</strong> (MVP mode).
        Stripe and Razorpay subscription checkout are scheduled for Phase 8 — no charges are active.
      </Alert>

      <div className="grid gap-4 sm:grid-cols-2">
        {meters.map((m) => {
          const pct = Math.min(100, Math.round((m.used / Math.max(m.limit, 1)) * 100));
          return (
            <Card key={m.label} className="p-5">
              <div className="flex items-center justify-between text-xs mb-2">
                <span className="font-medium text-muted">{m.label}</span>
                <span className="font-semibold text-ink tabular-nums">{m.display}</span>
              </div>
              <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                <div
                  className="h-full rounded-full bg-brand-600 transition-all"
                  style={{ width: `${pct}%` }}
                />
              </div>
            </Card>
          );
        })}
      </div>

      <Card className="p-5 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-50 text-brand-600">
            <CreditCard className="h-5 w-5" />
          </div>
          <div>
            <p className="text-sm font-semibold text-ink">Posts published this month: {data.usage.postsPublished}</p>
            <p className="text-xs text-muted">AI tokens recorded: {data.usage.aiTokens.toLocaleString()}</p>
          </div>
        </div>
        <Badge tone="neutral">Provider: {data.subscription.billingProvider}</Badge>
      </Card>
    </div>
  );
}
