'use client';

import React, { Suspense, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Activity, Facebook, PenSquare, Unlink } from 'lucide-react';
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

interface AccountRecord {
  id: string;
  provider: 'facebook' | 'instagram';
  providerAccountId: string;
  accountName: string;
  username: string | null;
  accountType: string | null;
  scopes: string[];
  capabilities: {
    supportedFormats: string[];
    supportsInsights: boolean;
    supportsCarousel: boolean;
    supportsTextOnly: boolean;
  };
  tokenExpiresAt: string | null;
  status: string;
  lastHealthCheckAt: string | null;
  lastError: string | null;
}

function ConnectedAccountsInner() {
  const searchParams = useSearchParams();
  const { activeWorkspace, system } = useWorkspace();
  const [accounts, setAccounts] = useState<AccountRecord[]>([]);
  const [metaConfigured, setMetaConfigured] = useState(false);
  const [loading, setLoading] = useState(true);
  const [connecting, setConnecting] = useState(false);
  const [notice, setNotice] = useState<{ tone: 'success' | 'danger' | 'warning'; text: string } | null>(null);

  useEffect(() => {
    const connected = searchParams.get('connected');
    const err = searchParams.get('error');
    if (connected) {
      setNotice({
        tone: 'success',
        text: `Connected ${connected} Facebook Page(s). You can now create and publish posts.`,
      });
    }
    if (err) setNotice({ tone: 'danger', text: err });
  }, [searchParams]);

  const loadAccounts = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/social/accounts');
      if (res.ok) {
        const json = await res.json();
        setAccounts((json.accounts ?? []).filter((a: AccountRecord) => a.provider === 'facebook'));
        setMetaConfigured(Boolean(json.metaConfigured));
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (activeWorkspace?.id) void loadAccounts();
  }, [activeWorkspace?.id, loadAccounts]);

  const handleConnectFacebook = async () => {
    setConnecting(true);
    setNotice(null);
    try {
      const res = await fetch('/api/social/accounts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ provider: 'facebook', returnTo: '/accounts' }),
      });
      const data = await res.json();
      if (!res.ok) {
        setNotice({ tone: 'danger', text: data.error?.message ?? 'Could not initiate Facebook OAuth.' });
        return;
      }
      if (data.authorizationUrl) {
        window.location.href = data.authorizationUrl;
      }
    } catch {
      setNotice({ tone: 'danger', text: 'Unable to reach server. Make sure npm run dev is running.' });
    } finally {
      setConnecting(false);
    }
  };

  const handleHealthCheck = async (id: string) => {
    const res = await fetch(`/api/social/accounts/${id}/health`, { method: 'POST' });
    const data = await res.json();
    setNotice({
      tone: data.healthy ? 'success' : 'warning',
      text: data.message ?? `Account status: ${data.status}`,
    });
    void loadAccounts();
  };

  const handleDisconnect = async (id: string) => {
    const res = await fetch(`/api/social/accounts/${id}`, { method: 'DELETE' });
    const data = await res.json();
    if (!res.ok) {
      setNotice({ tone: 'danger', text: data.error?.message ?? 'Disconnect failed.' });
      return;
    }
    setNotice({
      tone: data.warning ? 'warning' : 'success',
      text: data.warning ?? 'Facebook Page disconnected and stored credentials removed.',
    });
    void loadAccounts();
  };

  return (
    <div>
      <PageHeader
        title="Connected Accounts"
        description="Connect your Facebook Page via official Meta OAuth to create, schedule, and publish posts."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {accounts.length > 0 && (
              <Link href="/posts/new">
                <Button variant="outline">
                  <PenSquare className="h-4 w-4" /> Create Post
                </Button>
              </Link>
            )}
            <Button loading={connecting} onClick={() => void handleConnectFacebook()}>
              <Facebook className="h-4 w-4" /> Connect Facebook Page
            </Button>
          </div>
        }
      />

      {!metaConfigured && (
        <Alert tone="warning" title="Meta Developer App credentials required" className="mb-5">
          Set <code>META_APP_ID</code>, <code>META_APP_SECRET</code>, and{' '}
          <code>META_OAUTH_REDIRECT_URI</code> (<code>{system?.meta.redirectUri}</code>) in your
          environment. No account is ever marked connected without verified Meta OAuth tokens.
        </Alert>
      )}

      {notice && (
        <Alert tone={notice.tone} className="mb-5">
          {notice.text}
        </Alert>
      )}

      {loading ? (
        <LoadingBlock label="Loading connected Facebook Pages..." />
      ) : accounts.length === 0 ? (
        <Card className="p-6">
          <EmptyState
            icon={<Facebook className="h-5 w-5 text-blue-600" />}
            title="No Facebook Page connected yet"
            description="Connect your Facebook Page via official Meta OAuth to start creating, scheduling, and publishing posts directly from PulseDeck."
            action={
              <Button size="sm" loading={connecting} onClick={() => void handleConnectFacebook()}>
                <Facebook className="h-4 w-4" /> Connect Facebook Page
              </Button>
            }
          />
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {accounts.map((acc) => {
            const meta = getStatusMeta(acc.status);
            return (
              <Card key={acc.id} className="p-5 flex flex-col gap-3">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="text-sm font-semibold text-ink">{acc.accountName}</h3>
                      <Badge tone={meta.tone}>{meta.label}</Badge>
                    </div>
                    <div className="mt-1.5 flex items-center gap-2">
                      <PlatformPill provider="facebook" size="xs" />
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {acc.capabilities.supportedFormats.map((fmt) => (
                    <span
                      key={fmt}
                      className="rounded-md bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-700"
                    >
                      {fmt}
                    </span>
                  ))}
                  <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-700">
                    insights: {acc.capabilities.supportsInsights ? 'yes' : 'no'}
                  </span>
                </div>

                <p className="text-[11px] text-muted">
                  Token expires: {acc.tokenExpiresAt ? formatDateInTz(acc.tokenExpiresAt, activeWorkspace?.timezone) : 'Never / long-lived'}
                </p>

                {acc.lastError && <Alert tone="danger">{acc.lastError}</Alert>}

                <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-line">
                  <Link href="/posts/new">
                    <Button size="sm">
                      <PenSquare className="h-3.5 w-3.5" /> Create Post
                    </Button>
                  </Link>
                  <Button size="sm" variant="outline" onClick={() => void handleHealthCheck(acc.id)}>
                    <Activity className="h-3.5 w-3.5" /> Check Health
                  </Button>
                  {acc.status !== 'disconnected' && (
                    <Button size="sm" variant="ghost" onClick={() => void handleDisconnect(acc.id)}>
                      <Unlink className="h-3.5 w-3.5 text-rose-600" /> Disconnect
                    </Button>
                  )}
                </div>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}

export default function ConnectedAccountsPage() {
  return (
    <Suspense fallback={<LoadingBlock label="Loading accounts..." />}>
      <ConnectedAccountsInner />
    </Suspense>
  );
}
