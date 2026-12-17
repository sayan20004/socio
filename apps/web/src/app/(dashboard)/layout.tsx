'use client';

import React from 'react';
import { WorkspaceProvider, useWorkspace } from '@/components/workspace-context';
import { DashboardShell } from '@/components/dashboard-shell';
import { Alert, LoadingBlock } from '@/components/ui/primitives';

function DashboardGate({ children }: { children: React.ReactNode }) {
  const { loading, error, user } = useWorkspace();

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-canvas">
        <LoadingBlock label="Loading your workspace..." />
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-canvas p-6">
        <div className="max-w-md w-full">
          <Alert tone="danger" title="Workspace unavailable">
            {error}
          </Alert>
        </div>
      </div>
    );
  }

  if (!user) return null;

  return <DashboardShell>{children}</DashboardShell>;
}

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  return (
    <WorkspaceProvider>
      <DashboardGate>{children}</DashboardGate>
    </WorkspaceProvider>
  );
}
