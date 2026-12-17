'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { CheckCircle2, ShieldCheck, Trash2, UserPlus, XCircle } from 'lucide-react';
import { useWorkspace } from '@/components/workspace-context';
import {
  Alert,
  Badge,
  Button,
  Card,
  Input,
  Label,
  LoadingBlock,
  PageHeader,
  Select,
} from '@/components/ui/primitives';
import { formatDateInTz, getStatusMeta } from '@/lib/utils';

interface TeamMember {
  id: string;
  name: string;
  email: string;
  role: 'owner' | 'admin' | 'editor' | 'approver' | 'viewer';
  status: string;
  createdAt: string;
}

interface ApprovalItem {
  id: string;
  postId: string;
  postTitle: string | null;
  postCaption: string;
  decision: string;
  requestedBy: string;
  reviewer: string | null;
  notes: string | null;
  createdAt: string;
}

export default function TeamAndApprovalsPage() {
  const { activeWorkspace } = useWorkspace();
  const [members, setMembers] = useState<TeamMember[]>([]);
  const [approvals, setApprovals] = useState<ApprovalItem[]>([]);
  const [loading, setLoading] = useState(true);

  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteName, setInviteName] = useState('');
  const [inviteRole, setInviteRole] = useState<'admin' | 'editor' | 'approver' | 'viewer'>('editor');
  const [inviting, setInviting] = useState(false);
  const [notice, setNotice] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [mRes, aRes] = await Promise.all([fetch('/api/team'), fetch('/api/approvals')]);
      if (mRes.ok) {
        const json = await mRes.json();
        setMembers(json.members ?? []);
      }
      if (aRes.ok) {
        const json = await aRes.json();
        setApprovals(json.approvals ?? []);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (activeWorkspace?.id) void loadAll();
  }, [activeWorkspace?.id, loadAll]);

  const handleInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    setInviting(true);
    setNotice(null);
    try {
      const res = await fetch('/api/team', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: inviteEmail,
          name: inviteName.trim() || undefined,
          role: inviteRole,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setNotice({ tone: 'danger', text: data.error?.message ?? 'Invitation failed.' });
        return;
      }
      setNotice({
        tone: 'success',
        text: data.note ?? 'Team member added to workspace.',
      });
      setInviteEmail('');
      setInviteName('');
      void loadAll();
    } finally {
      setInviting(false);
    }
  };

  const handleRoleChange = async (memberId: string, role: string) => {
    const res = await fetch(`/api/team/${memberId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role }),
    });
    if (res.ok) void loadAll();
  };

  const handleRemove = async (memberId: string) => {
    const res = await fetch(`/api/team/${memberId}`, { method: 'DELETE' });
    if (res.ok) void loadAll();
  };

  const handleDecision = async (postId: string, decision: 'approved' | 'revision_requested' | 'rejected') => {
    const res = await fetch('/api/approvals', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ postId, decision }),
    });
    const data = await res.json();
    if (!res.ok) {
      setNotice({ tone: 'danger', text: data.error?.message ?? 'Approval decision failed.' });
      return;
    }
    setNotice({ tone: 'success', text: `Post marked as ${decision.replace('_', ' ')}.` });
    void loadAll();
  };

  if (loading) return <LoadingBlock label="Loading team and approvals..." />;

  return (
    <div>
      <PageHeader
        title="Clients and Team"
        description="Manage workspace members, RBAC permissions, and content approval decisions."
      />

      {notice && (
        <Alert tone={notice.tone} className="mb-5">
          {notice.text}
        </Alert>
      )}

      <div className="grid gap-6 lg:grid-cols-12">
        <Card className="p-5 lg:col-span-4">
          <h2 className="text-sm font-semibold text-ink mb-3 flex items-center gap-1.5">
            <UserPlus className="h-4 w-4 text-brand-600" /> Invite Team Member
          </h2>
          <form onSubmit={handleInvite} className="space-y-3">
            <div>
              <Label htmlFor="inv-email">Email</Label>
              <Input
                id="inv-email"
                type="email"
                required
                value={inviteEmail}
                onChange={(e) => setInviteEmail(e.target.value)}
                placeholder="teammate@agency.com"
              />
            </div>
            <div>
              <Label htmlFor="inv-name">Name (optional)</Label>
              <Input
                id="inv-name"
                value={inviteName}
                onChange={(e) => setInviteName(e.target.value)}
                placeholder="Priya Das"
              />
            </div>
            <div>
              <Label htmlFor="inv-role">Role</Label>
              <Select
                id="inv-role"
                value={inviteRole}
                onChange={(e) => setInviteRole(e.target.value as typeof inviteRole)}
              >
                <option value="admin">Admin — manage team & accounts</option>
                <option value="editor">Editor — draft, AI & schedule</option>
                <option value="approver">Approver — review & approve</option>
                <option value="viewer">Viewer — read-only</option>
              </Select>
            </div>
            <Button type="submit" loading={inviting} className="w-full">
              Add / Invite Member
            </Button>
          </form>
        </Card>

        <Card className="overflow-x-auto lg:col-span-8">
          <div className="border-b border-line px-5 py-3">
            <h2 className="text-sm font-semibold text-ink">Workspace Members ({members.length})</h2>
          </div>
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 border-b border-line text-[11px] uppercase text-muted">
              <tr>
                <th className="px-4 py-2.5">Member</th>
                <th className="px-4 py-2.5">Role</th>
                <th className="px-4 py-2.5">Status</th>
                <th className="px-4 py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {members.map((m) => {
                const meta = getStatusMeta(m.status);
                return (
                  <tr key={m.id}>
                    <td className="px-4 py-3">
                      <p className="font-semibold text-ink">{m.name}</p>
                      <p className="text-muted">{m.email}</p>
                    </td>
                    <td className="px-4 py-3">
                      {m.role === 'owner' ? (
                        <Badge tone="brand">Owner</Badge>
                      ) : (
                        <Select
                          value={m.role}
                          onChange={(e) => void handleRoleChange(m.id, e.target.value)}
                          className="h-8 w-28 text-xs"
                        >
                          <option value="admin">admin</option>
                          <option value="editor">editor</option>
                          <option value="approver">approver</option>
                          <option value="viewer">viewer</option>
                        </Select>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <Badge tone={meta.tone}>{meta.label}</Badge>
                    </td>
                    <td className="px-4 py-3 text-right">
                      {m.role !== 'owner' && (
                        <Button size="sm" variant="ghost" onClick={() => void handleRemove(m.id)}>
                          <Trash2 className="h-3.5 w-3.5 text-rose-600" />
                        </Button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Card>
      </div>

      {/* Approvals Queue */}
      <Card className="mt-6 p-5">
        <h2 className="text-sm font-semibold text-ink mb-4 flex items-center gap-1.5">
          <ShieldCheck className="h-4 w-4 text-brand-600" /> Content Approvals Queue
        </h2>
        {approvals.length === 0 ? (
          <p className="text-xs text-muted">No approval requests submitted yet.</p>
        ) : (
          <div className="divide-y divide-line">
            {approvals.map((a) => {
              const meta = getStatusMeta(a.decision);
              return (
                <div key={a.id} className="flex flex-col gap-3 py-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0">
                    <Link href={`/posts/${a.postId}`} className="text-sm font-semibold text-ink hover:text-brand-600">
                      {a.postTitle || a.postCaption.slice(0, 70) || 'Untitled post'}
                    </Link>
                    <p className="text-xs text-muted mt-0.5">
                      Requested by {a.requestedBy} • {formatDateInTz(a.createdAt, activeWorkspace?.timezone)}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <Badge tone={meta.tone}>{meta.label}</Badge>
                    {a.decision === 'pending' && (
                      <>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => void handleDecision(a.postId, 'approved')}
                        >
                          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" /> Approve
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => void handleDecision(a.postId, 'revision_requested')}
                        >
                          Revise
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => void handleDecision(a.postId, 'rejected')}
                        >
                          <XCircle className="h-3.5 w-3.5 text-rose-600" />
                        </Button>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Card>
    </div>
  );
}
