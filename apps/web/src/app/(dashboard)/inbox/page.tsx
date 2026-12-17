'use client';

import React from 'react';
import { Inbox } from 'lucide-react';
import { useWorkspace } from '@/components/workspace-context';
import { Alert, Card, EmptyState, PageHeader } from '@/components/ui/primitives';

export default function SocialInboxPage() {
  const { system } = useWorkspace();

  return (
    <div>
      <PageHeader
        title="Social Inbox"
        description="Unified comments and permitted direct messages with human-approved AI reply suggestions (Phase 8)."
      />
      <Alert tone="info" className="mb-5">
        Webhook endpoint status:{' '}
        <strong>{system?.meta.webhookConfigured ? 'Configured & signature-verified' : 'Awaiting META_WEBHOOK_VERIFY_TOKEN & META_APP_SECRET'}</strong>.
        Incoming Meta webhooks are verified via <code>X-Hub-Signature-256</code> and deduplicated in MongoDB <code>webhook_events</code>.
      </Alert>
      <Card className="p-6">
        <EmptyState
          icon={<Inbox className="h-5 w-5" />}
          title="Unified Social Inbox arrives in Phase 8"
          description="Live comment and DM ingestion requires approved Meta messaging permissions and verified Page/IG webhook subscriptions. The MongoDB conversations schema and AI Engagement Reply workflow are already in place."
        />
      </Card>
    </div>
  );
}
