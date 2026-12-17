'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  BarChart3,
  Bell,
  CalendarDays,
  ChevronDown,
  Clock,
  CreditCard,
  Globe,
  Image as ImageIcon,
  Inbox,
  LayoutDashboard,
  Link2,
  LogOut,
  Menu,
  PenSquare,
  Plus,
  Settings,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import { cn, COMMON_TIMEZONES, formatDateInTz } from '@/lib/utils';
import { PulseDeckLogo } from './brand/logo';
import { useWorkspace } from './workspace-context';
import { Button, Input, Label, Modal, Select } from './ui/primitives';

const NAV_ITEMS = [
  { href: '/dashboard', label: 'Overview', icon: LayoutDashboard },
  { href: '/ai-studio', label: 'AI Studio', icon: Sparkles },
  { href: '/posts/new', label: 'Create Post', icon: PenSquare },
  { href: '/calendar', label: 'Content Calendar', icon: CalendarDays },
  { href: '/queue', label: 'Publishing Queue', icon: Clock },
  { href: '/media', label: 'Media Library', icon: ImageIcon },
  { href: '/inbox', label: 'Social Inbox', icon: Inbox, badge: 'Soon' },
  { href: '/analytics', label: 'Analytics', icon: BarChart3 },
  { href: '/accounts', label: 'Connected Accounts', icon: Link2 },
  { href: '/team', label: 'Clients and Team', icon: Users },
  { href: '/settings', label: 'Settings', icon: Settings },
  { href: '/billing', label: 'Billing', icon: CreditCard },
];

interface NotificationItem {
  id: string;
  title: string;
  message: string;
  link?: string | null;
  readAt?: string | null;
  createdAt: string;
}

export function DashboardShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { user, activeWorkspace, workspaces, switchWorkspace } = useWorkspace();

  const [mobileOpen, setMobileOpen] = useState(false);
  const [wsModalOpen, setWsModalOpen] = useState(false);
  const [newWsName, setNewWsName] = useState('');
  const [newWsTz, setNewWsTz] = useState('Asia/Kolkata');
  const [creatingWs, setCreatingWs] = useState(false);

  const [notifOpen, setNotifOpen] = useState(false);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);

  const loadNotifications = useCallback(async () => {
    try {
      const res = await fetch('/api/notifications');
      if (!res.ok) return;
      const data = await res.json();
      setNotifications(data.notifications ?? []);
      setUnreadCount(data.unreadCount ?? 0);
    } catch {
      // Ignore transient poll errors
    }
  }, []);

  useEffect(() => {
    if (activeWorkspace?.id) {
      void loadNotifications();
    }
  }, [activeWorkspace?.id, loadNotifications]);

  const handleMarkAllRead = async () => {
    await fetch('/api/notifications', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ markAll: true }),
    });
    void loadNotifications();
  };

  const handleLogout = async () => {
    await fetch('/api/auth/logout', { method: 'POST' });
    router.replace('/login');
  };

  const handleCreateWorkspace = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newWsName.trim()) return;
    setCreatingWs(true);
    try {
      const res = await fetch('/api/workspaces', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: newWsName.trim(), timezone: newWsTz }),
      });
      const data = await res.json();
      if (res.ok && data.workspace?.id) {
        setWsModalOpen(false);
        setNewWsName('');
        await switchWorkspace(data.workspace.id);
      }
    } finally {
      setCreatingWs(false);
    }
  };

  const sidebarContent = (
    <div className="flex h-full flex-col bg-white border-r border-line">
      <div className="flex h-16 items-center justify-between px-4 border-b border-line">
        <Link href="/dashboard" onClick={() => setMobileOpen(false)}>
          <PulseDeckLogo />
        </Link>
        <button
          onClick={() => setMobileOpen(false)}
          className="rounded-lg p-1.5 text-muted hover:bg-slate-100 lg:hidden"
          aria-label="Close navigation"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Workspace Switcher */}
      <div className="px-3 py-3 border-b border-line">
        <div className="flex items-center justify-between mb-1 px-1">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
            Workspace
          </span>
          <button
            onClick={() => setWsModalOpen(true)}
            className="inline-flex items-center gap-0.5 text-[11px] font-medium text-brand-600 hover:text-brand-700"
          >
            <Plus className="h-3 w-3" /> New
          </button>
        </div>
        <div className="relative">
          <select
            aria-label="Switch workspace"
            value={activeWorkspace?.id ?? ''}
            onChange={(e) => {
              if (e.target.value) void switchWorkspace(e.target.value);
            }}
            className="w-full appearance-none rounded-lg border border-line bg-slate-50 px-3 py-2 pr-8 text-xs font-medium text-ink focus:border-brand-500 focus:outline-none"
          >
            {workspaces.map((ws) => (
              <option key={ws.id} value={ws.id}>
                {ws.name} ({ws.role})
              </option>
            ))}
          </select>
          <ChevronDown className="pointer-events-none absolute right-2.5 top-2.5 h-3.5 w-3.5 text-muted" />
        </div>
      </div>

      {/* Main Nav */}
      <nav className="flex-1 overflow-y-auto px-3 py-3 space-y-0.5" aria-label="Main navigation">
        {NAV_ITEMS.map((item) => {
          const active =
            item.href === '/dashboard'
              ? pathname === '/dashboard'
              : pathname === item.href || pathname.startsWith(`${item.href}/`);
          const Icon = item.icon;
          return (
            <Link
              key={item.href}
              href={item.href}
              onClick={() => setMobileOpen(false)}
              className={cn(
                'flex items-center justify-between rounded-lg px-3 py-2 text-[13px] font-medium transition-colors',
                active
                  ? 'bg-brand-50 text-brand-700'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-ink'
              )}
            >
              <span className="flex items-center gap-2.5">
                <Icon className={cn('h-4 w-4', active ? 'text-brand-600' : 'text-slate-400')} />
                {item.label}
              </span>
              {item.badge && (
                <span className="rounded-full bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-500">
                  {item.badge}
                </span>
              )}
            </Link>
          );
        })}
      </nav>

      {/* User Footer */}
      <div className="border-t border-line p-3">
        <div className="flex items-center justify-between gap-2 rounded-lg bg-slate-50 px-3 py-2">
          <div className="min-w-0">
            <p className="truncate text-xs font-semibold text-ink">{user?.name ?? '—'}</p>
            <p className="truncate text-[11px] text-muted">{user?.email ?? ''}</p>
          </div>
          <button
            onClick={() => void handleLogout()}
            title="Sign out"
            aria-label="Sign out"
            className="rounded-lg p-1.5 text-muted hover:bg-white hover:text-rose-600 transition-colors"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-canvas">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:fixed lg:inset-y-0 lg:flex lg:w-64 lg:flex-col z-30">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-40 flex lg:hidden">
          <div className="fixed inset-0 bg-slate-900/40" onClick={() => setMobileOpen(false)} />
          <div className="relative flex w-64 max-w-[85vw] flex-col">{sidebarContent}</div>
        </div>
      )}

      {/* Main Column */}
      <div className="flex flex-1 flex-col lg:pl-64 min-w-0">
        <header className="sticky top-0 z-20 flex h-16 items-center justify-between gap-3 border-b border-line bg-white/90 px-4 backdrop-blur sm:px-6">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => setMobileOpen(true)}
              className="rounded-lg p-2 text-muted hover:bg-slate-100 lg:hidden"
              aria-label="Open navigation"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="hidden sm:flex items-center gap-1.5 rounded-full border border-line bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-muted">
              <Globe className="h-3.5 w-3.5 text-slate-400" />
              <span>{activeWorkspace?.timezone ?? 'UTC'}</span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {/* Notifications */}
            <div className="relative">
              <button
                onClick={() => {
                  setNotifOpen((v) => !v);
                  if (!notifOpen) void loadNotifications();
                }}
                className="relative rounded-lg border border-line bg-white p-2 text-muted hover:text-ink hover:bg-slate-50"
                aria-label="Notifications"
              >
                <Bell className="h-4 w-4" />
                {unreadCount > 0 && (
                  <span className="absolute -right-1 -top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-brand-600 px-1 text-[10px] font-semibold text-white">
                    {unreadCount}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div className="absolute right-0 mt-2 w-80 rounded-xl border border-line bg-white shadow-xl z-40">
                  <div className="flex items-center justify-between border-b border-line px-4 py-2.5">
                    <span className="text-xs font-semibold text-ink">Notifications</span>
                    {unreadCount > 0 && (
                      <button
                        onClick={() => void handleMarkAllRead()}
                        className="text-[11px] font-medium text-brand-600 hover:underline"
                      >
                        Mark all read
                      </button>
                    )}
                  </div>
                  <div className="max-h-72 overflow-y-auto divide-y divide-line">
                    {notifications.length === 0 ? (
                      <p className="p-4 text-xs text-muted text-center">No notifications yet.</p>
                    ) : (
                      notifications.map((n) => (
                        <div
                          key={n.id}
                          className={cn('px-4 py-3 text-xs', !n.readAt && 'bg-brand-50/40')}
                        >
                          <p className="font-semibold text-ink">{n.title}</p>
                          <p className="mt-0.5 text-muted">{n.message}</p>
                          <p className="mt-1 text-[10px] text-slate-400">
                            {formatDateInTz(n.createdAt, activeWorkspace?.timezone)}
                          </p>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>

            <Link href="/posts/new">
              <Button size="sm">
                <Plus className="h-3.5 w-3.5" />
                Create Post
              </Button>
            </Link>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1400px] w-full mx-auto">
          {children}
        </main>
      </div>

      {/* Create Workspace Modal */}
      <Modal
        open={wsModalOpen}
        onClose={() => setWsModalOpen(false)}
        title="Create new workspace"
      >
        <form onSubmit={handleCreateWorkspace} className="space-y-4">
          <div>
            <Label htmlFor="ws-name">Workspace / client name</Label>
            <Input
              id="ws-name"
              placeholder="e.g., Sunrise Bakery"
              value={newWsName}
              onChange={(e) => setNewWsName(e.target.value)}
              required
            />
          </div>
          <div>
            <Label htmlFor="ws-tz">Default timezone</Label>
            <Select id="ws-tz" value={newWsTz} onChange={(e) => setNewWsTz(e.target.value)}>
              {COMMON_TIMEZONES.map((tz) => (
                <option key={tz} value={tz}>
                  {tz}
                </option>
              ))}
            </Select>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setWsModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={creatingWs}>
              Create workspace
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
