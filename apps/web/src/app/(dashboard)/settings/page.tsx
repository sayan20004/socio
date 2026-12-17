'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Save, Trash2 } from 'lucide-react';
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
import { COMMON_TIMEZONES, formatDateInTz } from '@/lib/utils';

interface AuditLogRow {
  id: string;
  actorEmail: string;
  action: string;
  resourceType: string;
  resourceId: string | null;
  createdAt: string;
}

export default function SettingsPage() {
  const router = useRouter();
  const { activeWorkspace, system, refresh } = useWorkspace();

  const [name, setName] = useState(activeWorkspace?.name ?? '');
  const [timezone, setTimezone] = useState(activeWorkspace?.timezone ?? 'UTC');
  const [industry, setIndustry] = useState(activeWorkspace?.industry ?? '');
  const [website, setWebsite] = useState(activeWorkspace?.website ?? '');
  const [description, setDescription] = useState(activeWorkspace?.description ?? '');
  const [requireApproval, setRequireApproval] = useState(Boolean(activeWorkspace?.requireApproval));

  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);
  const [auditLogs, setAuditLogs] = useState<AuditLogRow[]>([]);

  useEffect(() => {
    if (!activeWorkspace) return;
    setName(activeWorkspace.name);
    setTimezone(activeWorkspace.timezone);
    setIndustry(activeWorkspace.industry ?? '');
    setWebsite(activeWorkspace.website ?? '');
    setDescription(activeWorkspace.description ?? '');
    setRequireApproval(activeWorkspace.requireApproval);
  }, [activeWorkspace]);

  const loadLogs = useCallback(async () => {
    const res = await fetch('/api/audit-logs');
    if (res.ok) {
      const json = await res.json();
      setAuditLogs(json.logs ?? []);
    }
  }, []);

  useEffect(() => {
    if (activeWorkspace?.id) void loadLogs();
  }, [activeWorkspace?.id, loadLogs]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeWorkspace) return;
    setSaving(true);
    setNotice(null);
    try {
      const res = await fetch(`/api/workspaces/${activeWorkspace.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, timezone, industry, website, description, requireApproval }),
      });
      const data = await res.json();
      if (!res.ok) {
        setNotice({ tone: 'danger', text: data.error?.message ?? 'Update failed.' });
        return;
      }
      await refresh();
      setNotice({ tone: 'success', text: 'Workspace settings saved.' });
      void loadLogs();
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteWorkspace = async () => {
    if (!activeWorkspace) return;
    if (!window.confirm(`Delete workspace "${activeWorkspace.name}" permanently?`)) return;
    const res = await fetch(`/api/workspaces/${activeWorkspace.id}`, { method: 'DELETE' });
    if (res.ok) {
      await refresh();
      router.push('/dashboard');
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Settings"
        description="Workspace profile, default timezone, approval policy, integration status, and audit trail."
      />

      {notice && <Alert tone={notice.tone}>{notice.text}</Alert>}

      <div className="grid gap-6 lg:grid-cols-12">
        <Card className="p-6 lg:col-span-7">
          <h2 className="text-sm font-semibold text-ink mb-4">Workspace Profile</h2>
          <form onSubmit={handleSave} className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <Label htmlFor="set-name">Workspace name</Label>
                <Input id="set-name" value={name} onChange={(e) => setName(e.target.value)} required />
              </div>
              <div>
                <Label htmlFor="set-tz">Default timezone</Label>
                <Select id="set-tz" value={timezone} onChange={(e) => setTimezone(e.target.value)}>
                  {COMMON_TIMEZONES.map((tz) => (
                    <option key={tz} value={tz}>
                      {tz}
                    </option>
                  ))}
                </Select>
              </div>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <Label htmlFor="set-ind">Industry</Label>
                <Input id="set-ind" value={industry} onChange={(e) => setIndustry(e.target.value)} />
              </div>
              <div>
                <Label htmlFor="set-web">Website</Label>
                <Input id="set-web" type="url" placeholder="https://" value={website} onChange={(e) => setWebsite(e.target.value)} />
              </div>
            </div>
            <div>
              <Label htmlFor="set-desc">Description</Label>
              <Textarea id="set-desc" rows={3} value={description} onChange={(e) => setDescription(e.target.value)} />
            </div>
            <label className="flex items-center gap-2 text-xs text-ink cursor-pointer">
              <input
                type="checkbox"
                checked={requireApproval}
                onChange={(e) => setRequireApproval(e.target.checked)}
                className="rounded border-slate-300 text-brand-600"
              />
              Require reviewer approval before scheduling or publishing posts
            </label>
            <Button type="submit" loading={saving}>
              <Save className="h-4 w-4" /> Save Settings
            </Button>
          </form>
        </Card>

        <Card className="p-6 lg:col-span-5 space-y-3">
          <h2 className="text-sm font-semibold text-ink">Infrastructure & Integration Status</h2>
          <div className="space-y-2 text-xs">
            <div className="flex items-center justify-between py-1.5 border-b border-line">
              <span className="text-muted">MongoDB</span>
              <Badge tone={system?.database.connected ? 'success' : 'danger'}>
                {system?.database.status ?? 'unknown'}
              </Badge>
            </div>
            <div className="flex items-center justify-between py-1.5 border-b border-line">
              <span className="text-muted">Job Queue</span>
              <Badge tone={system?.database.connected ? 'success' : 'danger'}>
                {system?.queue.mode ?? 'mongodb'}
              </Badge>
            </div>
            <div className="flex items-center justify-between py-1.5 border-b border-line">
              <span className="text-muted">Meta Graph API ({system?.meta.graphApiVersion})</span>
              <Badge tone={system?.meta.configured ? 'success' : 'warning'}>
                {system?.meta.configured ? 'Configured' : 'Missing keys'}
              </Badge>
            </div>
            <div className="flex items-center justify-between py-1.5 border-b border-line">
              <span className="text-muted">AI Providers</span>
              <Badge tone={system?.ai.liveAvailable ? 'success' : 'warning'}>
                {system?.ai.liveAvailable ? 'Live key present' : 'Missing keys'}
              </Badge>
            </div>
            <div className="flex items-center justify-between py-1.5">
              <span className="text-muted">Media Storage</span>
              <Badge tone={system?.storage.provider === 's3' ? 'success' : 'neutral'}>
                {system?.storage.provider ?? 'local'}
              </Badge>
            </div>
          </div>
          <div className="pt-2 text-[11px] text-muted">
            <p className="font-semibold text-ink mb-1">Meta Webhook Callback</p>
            <code className="block rounded bg-slate-100 p-2 break-all">/api/webhooks/meta</code>
          </div>
        </Card>
      </div>

      {/* Audit Logs */}
      <Card className="overflow-x-auto">
        <div className="border-b border-line px-5 py-3">
          <h2 className="text-sm font-semibold text-ink">Audit Trail</h2>
        </div>
        {auditLogs.length === 0 ? (
          <p className="p-5 text-xs text-muted">No audit logs available (requires owner or admin role).</p>
        ) : (
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 border-b border-line text-[11px] uppercase text-muted">
              <tr>
                <th className="px-4 py-2.5">Action</th>
                <th className="px-4 py-2.5">Actor</th>
                <th className="px-4 py-2.5">Resource</th>
                <th className="px-4 py-2.5">Time</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {auditLogs.map((l) => (
                <tr key={l.id}>
                  <td className="px-4 py-2.5 font-medium text-ink">{l.action}</td>
                  <td className="px-4 py-2.5 text-muted">{l.actorEmail}</td>
                  <td className="px-4 py-2.5 text-muted">{l.resourceType}</td>
                  <td className="px-4 py-2.5 text-muted tabular-nums">
                    {formatDateInTz(l.createdAt, activeWorkspace?.timezone)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>

      {activeWorkspace?.role === 'owner' && (
        <Card className="border-rose-200 p-5">
          <h2 className="text-sm font-semibold text-rose-700">Danger Zone</h2>
          <p className="mt-1 text-xs text-muted">
            Permanently remove this workspace and all associated posts, jobs, brand data, and connected accounts.
          </p>
          <Button variant="danger" size="sm" className="mt-3" onClick={() => void handleDeleteWorkspace()}>
            <Trash2 className="h-3.5 w-3.5" /> Delete Workspace
          </Button>
        </Card>
      )}
    </div>
  );
}
