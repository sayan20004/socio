import Link from 'next/link';
import { PulseDeckLogo } from '@/components/brand/logo';

export default function PrivacyPolicyPage() {
  return (
    <div className="min-h-screen bg-canvas py-12 px-4 sm:px-6">
      <div className="mx-auto max-w-3xl rounded-2xl border border-line bg-white p-8 shadow-card">
        <Link href="/" className="inline-block mb-6">
          <PulseDeckLogo />
        </Link>
        <h1 className="text-2xl font-semibold tracking-tight text-ink">Privacy Policy</h1>
        <p className="mt-2 text-xs text-muted">Last updated: December 17, 2026</p>

        <div className="mt-6 space-y-5 text-sm leading-relaxed text-slate-700">
          <section>
            <h2 className="font-semibold text-ink">1. Information We Process</h2>
            <p className="mt-1">
              PulseDeck stores account details (name, email, hashed password), workspace settings,
              drafted social media content, uploaded media assets, brand profiles, and authorized
              social account metadata returned via official Meta OAuth flows.
            </p>
          </section>
          <section>
            <h2 className="font-semibold text-ink">2. Credential Security</h2>
            <p className="mt-1">
              Social access tokens issued by Meta are encrypted at rest using AES-256-GCM and are
              never exposed to browser clients or written to application logs.
            </p>
          </section>
          <section>
            <h2 className="font-semibold text-ink">3. How We Use Meta Platform Data</h2>
            <p className="mt-1">
              Connected Facebook Page and Instagram Professional permissions are used solely to
              verify connection health, publish posts scheduled by authorized workspace members, and
              retrieve permitted performance insights requested by the workspace.
            </p>
          </section>
          <section>
            <h2 className="font-semibold text-ink">4. Disconnecting & Data Deletion</h2>
            <p className="mt-1">
              Workspace administrators can disconnect any social account immediately under Connected
              Accounts, removing stored credentials. See our{' '}
              <Link href="/data-deletion" className="text-brand-600 hover:underline">
                Data Deletion Instructions
              </Link>{' '}
              for full workspace removal.
            </p>
          </section>
        </div>
      </div>
    </div>
  );
}
