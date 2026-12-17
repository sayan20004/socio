'use client';

import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import type { SystemHealthStatus, WorkspaceRole, WorkspaceSummary } from '@social-ai/types';

export interface ActiveWorkspace extends WorkspaceSummary {
  role: WorkspaceRole;
}

interface WorkspaceContextValue {
  loading: boolean;
  error: string | null;
  user: {
    id: string;
    name: string;
    email: string;
    avatarUrl?: string | null;
  } | null;
  activeWorkspace: ActiveWorkspace | null;
  workspaces: WorkspaceSummary[];
  system: SystemHealthStatus | null;
  refresh: () => Promise<void>;
  switchWorkspace: (workspaceId: string) => Promise<void>;
}

const WorkspaceContext = createContext<WorkspaceContextValue>({
  loading: true,
  error: null,
  user: null,
  activeWorkspace: null,
  workspaces: [],
  system: null,
  refresh: async () => undefined,
  switchWorkspace: async () => undefined,
});

export function WorkspaceProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [user, setUser] = useState<WorkspaceContextValue['user']>(null);
  const [activeWorkspace, setActiveWorkspace] = useState<ActiveWorkspace | null>(null);
  const [workspaces, setWorkspaces] = useState<WorkspaceSummary[]>([]);
  const [system, setSystem] = useState<SystemHealthStatus | null>(null);

  const refresh = useCallback(async () => {
    try {
      setError(null);
      const res = await fetch('/api/auth/me', { cache: 'no-store' });
      if (res.status === 401) {
        setUser(null);
        router.replace('/login');
        return;
      }
      const data = await res.json();
      if (!res.ok) {
        setError(data.error?.message ?? 'Failed to load workspace.');
        return;
      }
      setUser(data.user);
      setActiveWorkspace(data.activeWorkspace);
      setWorkspaces(data.workspaces ?? []);
      setSystem(data.system ?? null);
    } catch {
      setError('Unable to reach server. Verify MongoDB is running.');
    } finally {
      setLoading(false);
    }
  }, [router]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const switchWorkspace = useCallback(
    async (workspaceId: string) => {
      const res = await fetch('/api/workspaces/switch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ workspaceId }),
      });
      if (res.ok) {
        await refresh();
        router.refresh();
      }
    },
    [refresh, router]
  );

  return (
    <WorkspaceContext.Provider
      value={{ loading, error, user, activeWorkspace, workspaces, system, refresh, switchWorkspace }}
    >
      {children}
    </WorkspaceContext.Provider>
  );
}

export function useWorkspace() {
  return useContext(WorkspaceContext);
}
