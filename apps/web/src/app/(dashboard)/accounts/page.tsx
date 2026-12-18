'use client';

import React, { Suspense, useCallback, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Activity, Facebook, Instagram, KeyRound, Link2, Unlink } from 'lucide-react';
import { useWorkspace } from '@/components/workspace-context';
import { PlatformPill } from '@/components/brand/logo';
import {
  Alert,
  Badge,
  Button,
  Card,
  EmptyState,
  Input,
  Label,
  LoadingBlock,
  PageHeader,
} from '@/components/ui/primitives';
import { formatDateInTz, getStatusMeta } from '@/lib/utils';

type ConnectProvider = 'facebook' | 'instagram' | 'meta';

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
  const router = useRouter();
  const searchParams = useSearchParams();
  const { activeWorkspace, system } = useWorkspace();
  const [accounts, setAccounts] = useState<AccountRecord[]>([]);
  const [metaConfigured, setMetaConfigured] = useState(false);
  const [loading, setLoading] = useState(true);
  const [connectingProvider, setConnectingProvider] = useState<ConnectProvider | null>(null);
  const [showTokenConnect, setShowTokenConnect] = useState(false);
  const [tokenInput, setTokenInput] = useState('');
  const [tokenSaving, setTokenSaving] = useState(false);
  const [notice, setNotice] = useState<{ tone: 'success' | 'danger' | 'warning'; text: string } | null>(null);

  useEffect(() => {
    const connected = searchParams.get('connected');
    const platform = searchParams.get('platform');
    const err = searchParams.get('error');
    if (connected) {
      const label =
        platform === 'facebook'
          ? 'Facebook Page'
          : platform === 'instagram'
            ? 'Instagram Professional account'
            : 'social account';
      setNotice({ tone: 'success', text: `Connected ${connected} ${label}(s) via Meta OAuth.` });
    }
    if (err) setNotice({ tone: 'danger', text: err });
  }, [searchParams]);

  const loadAccounts = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/social/accounts');
      if (res.ok) {
        const json = await res.json();
        setAccounts(json.accounts ?? []);
        setMetaConfigured(Boolean(json.metaConfigured));
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (activeWorkspace?.id) void loadAccounts();
  }, [activeWorkspace?.id, loadAccounts]);

  const handleConnect = async (provider: ConnectProvider) => {
    setConnectingProvider(provider);
    setNotice(null);
    try {
      const res = await fetch('/api/social/accounts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ provider, returnTo: '/accounts' }),
      });
      const data = await res.json();
      if (!res.ok) {
        setNotice({ tone: 'danger', text: data.error?.message ?? 'Could not initiate Meta OAuth.' });
        return;
      }
      if (data.authorizationUrl) {
        window.location.href = data.authorizationUrl;
      }
    } finally {
      setConnectingProvider(null);
    }
  };

  const handleConnectToken = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tokenInput.trim()) return;
    setTokenSaving(true);
    setNotice(null);
    try {
      const res = await fetch('/api/social/accounts/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accessToken: tokenInput.trim(), provider: 'instagram' }),
      });
      const data = await res.json();
      if (!res.ok) {
        setNotice({ tone: 'danger', text: data.error?.message ?? 'Could not verify token.' });
        return;
      }
      setTokenInput('');
      setShowTokenConnect(false);
      await loadAccounts();
      if (data.redirectTo) {
        router.push(data.redirectTo);
      } else {
        setNotice({ tone: 'success', text: `Connected ${data.connected ?? 1} Instagram account(s).` });
      }
    } catch {
      setNotice({ tone: 'danger', text: 'Could not reach the server. Try again.' });
    } finally {
      setTokenSaving(false);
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
      text: data.warning ?? 'Account disconnected and stored credentials removed.',
    });
    void loadAccounts();
  };

  return (
    <div>
      <PageHeader
        title="Connected Accounts"
        description="Official Meta OAuth for Facebook Pages and linked Instagram Professional accounts. Tokens are encrypted at rest with AES-256-GCM."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              loading={connectingProvider === 'facebook'}
              disabled={connectingProvider !== null && connectingProvider !== 'facebook'}
              onClick={() => void handleConnect('facebook')}
            >
              <Facebook className="h-4 w-4 text-blue-600" /> Connect Facebook
            </Button>
            <Button
              variant="outline"
              loading={connectingProvider === 'instagram'}
              disabled={connectingProvider !== null && connectingProvider !== 'instagram'}
              onClick={() => void handleConnect('instagram')}
            >
              <Instagram className="h-4 w-4 text-pink-600" /> Connect Instagram
            </Button>
            <Button
              loading={connectingProvider === 'meta'}
              disabled={connectingProvider !== null && connectingProvider !== 'meta'}
              onClick={() => void handleConnect('meta')}
            >
              <Link2 className="h-4 w-4" /> Connect Both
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
        <LoadingBlock label="Loading connected accounts..." />
      ) : accounts.length === 0 ? (
        <div className="space-y-4">
          <div className="grid gap-4 md:grid-cols-2">
            <Card className="p-6 flex flex-col justify-between gap-4">
              <div>
                <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-xl bg-blue-50 text-blue-600">
                  <Facebook className="h-5 w-5" />
                </div>
                <h3 className="text-sm font-semibold text-ink">Facebook Page</h3>
                <p className="mt-1 text-xs text-muted leading-relaxed">
                  Connect one or more Facebook Pages you manage to publish posts, images, videos, and
                  sync Page insights.
                </p>
              </div>
              <Button
                variant="outline"
                loading={connectingProvider === 'facebook'}
                disabled={connectingProvider !== null && connectingProvider !== 'facebook'}
                onClick={() => void handleConnect('facebook')}
              >
                <Facebook className="h-4 w-4 text-blue-600" /> Connect Facebook Page
              </Button>
            </Card>

            <Card className="p-6 flex flex-col justify-between gap-4">
              <div>
                <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-xl bg-pink-50 text-pink-600">
                  <Instagram className="h-5 w-5" />
                </div>
                <h3 className="text-sm font-semibold text-ink">Instagram Professional</h3>
                <p className="mt-1 text-xs text-muted leading-relaxed">
                  Connect an Instagram Business or Creator account linked to your Facebook Page.
                  Opens official Meta (Facebook) login to verify linked Page access.
                </p>
              </div>
              <Button
                variant="outline"
                loading={connectingProvider === 'instagram'}
                disabled={connectingProvider !== null && connectingProvider !== 'instagram'}
                onClick={() => void handleConnect('instagram')}
              >
                <Instagram className="h-4 w-4 text-pink-600" /> Connect Instagram Account
              </Button>
            </Card>
          </div>

          <EmptyState
            icon={<Link2 className="h-5 w-5" />}
            title="Want to connect both at once?"
            description="Authorize both your Facebook Pages and their linked Instagram Professional accounts in a single Meta OAuth flow."
            action={
              <Button
                size="sm"
                loading={connectingProvider === 'meta'}
                disabled={connectingProvider !== null && connectingProvider !== 'meta'}
                onClick={() => void handleConnect('meta')}
              >
                Connect Facebook + Instagram Together
              </Button>
            }
          />
        </div>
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
                      <PlatformPill provider={acc.provider} size="xs" />
                      {acc.username && <span className="text-xs text-muted">@{acc.username}</span>}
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

                <div className="flex items-center gap-2 pt-2 border-t border-line">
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

      <Card className="mt-6 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-ink flex items-center gap-2">
              <KeyRound className="h-4 w-4 text-pink-600" />
              Connect Instagram with Access Token (Testing / Unified Login)
            </h3>
            <p className="mt-1 text-xs text-muted">
              Getting an OAuth redirect error on localhost? Paste an access token from Meta App
              Dashboard → <strong>API setup with Unified login → Generate access tokens</strong> to
              connect your Instagram Professional account and jump straight to Analytics.
            </p>
          </div>
          <Button
            size="sm"
            variant="outline"
            onClick={() => setShowTokenConnect((prev) => !prev)}
          >
            {showTokenConnect ? 'Hide' : 'Use Access Token'}
          </Button>
        </div>

        {showTokenConnect && (
          <form onSubmit={(e) => void handleConnectToken(e)} className="mt-4 space-y-3 border-t border-line pt-4">
            <div>
              <Label htmlFor="meta-ig-token">Instagram / Meta Access Token</Label>
              <Input
                id="meta-ig-token"
                type="password"
                required
                placeholder="Paste EAA... or IG... access token (encrypted at rest with AES-256-GCM)"
                value={tokenInput}
                onChange={(e) => setTokenInput(e.target.value)}
              />
            </div>
            <div className="flex items-center gap-2">
              <Button type="submit" size="sm" loading={tokenSaving}>
                <Instagram className="h-3.5 w-3.5" /> Connect & View Analytics
              </Button>
              <span className="text-[11px] text-muted">
                Token is encrypted server-side and never returned by any API.
              </span>
            </div>
          </form>
        )}
      </Card>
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
