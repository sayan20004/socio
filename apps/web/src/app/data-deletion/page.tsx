import Link from 'next/link';
import { PulseDeckLogo } from '@/components/brand/logo';

export default function DataDeletionPage() {
  return (
    <div className="min-h-screen bg-canvas py-12 px-4 sm:px-6">
      <div className="mx-auto max-w-3xl rounded-2xl border border-line bg-white p-8 shadow-card">
        <Link href="/" className="inline-block mb-6">
          <PulseDeckLogo />
        </Link>
        <h1 className="text-2xl font-semibold tracking-tight text-ink">
          Data Deletion Instructions
        </h1>
        <p className="mt-2 text-xs text-muted">Meta App Review & User Privacy Compliance</p>

        <ol className="mt-6 list-decimal space-y-3 pl-5 text-sm leading-relaxed text-slate-700">
          <li>
            <strong>Disconnect a social account:</strong> Sign in, open{' '}
            <em>Connected Accounts</em>, and click <em>Disconnect</em>. PulseDeck immediately clears
            the encrypted access tokens stored for that account.
          </li>
          <li>
            <strong>Revoke app permissions inside Meta:</strong> Open your Facebook Account Settings
            → <em>Business Integrations</em>, select PulseDeck, and choose <em>Remove</em>.
          </li>
          <li>
            <strong>Delete a workspace and its content:</strong> Workspace owners can open{' '}
            <em>Settings → Danger Zone</em> and click <em>Delete Workspace</em> to remove posts,
            targets, publish jobs, brand profile, memberships, and connected account records.
          </li>
        </ol>
      </div>
    </div>
  );
}
