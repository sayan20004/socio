import Link from 'next/link';
import {
  ArrowRight,
  BarChart3,
  CalendarDays,
  CheckCircle2,
  Languages,
  Layers,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { PulseDeckLogo } from '@/components/brand/logo';

const FEATURES = [
  {
    icon: Sparkles,
    title: 'Structured AI Content Studio',
    body: 'Generate captions, hashtag groups, reel scripts, creative prompts, and weekly plans aligned with your workspace brand profile.',
  },
  {
    icon: Languages,
    title: 'English, Hindi & Bengali',
    body: 'Create culturally natural copy across English, Hindi, and Bengali with editable outputs, prompt versions, and usage history.',
  },
  {
    icon: CalendarDays,
    title: 'Timezone-Aware Calendar & Worker',
    body: 'Drag-and-drop rescheduling backed by durable MongoDB job records and an independent persistent Node.js worker.',
  },
  {
    icon: Layers,
    title: 'Independent Multi-Account Publishing',
    body: 'Publish to Facebook Pages and Instagram Professional accounts via official Meta APIs. Partial failures never mask each other.',
  },
  {
    icon: BarChart3,
    title: 'Honest, Verified Analytics',
    body: 'View synced reach, engagement, and follower snapshots with clear distinction between unavailable metrics and verified zeros.',
  },
  {
    icon: ShieldCheck,
    title: 'Tenant Isolation & Encrypted Tokens',
    body: 'Workspace-scoped MongoDB collections, RBAC (owner, admin, editor, approver, viewer), AES-256-GCM credentials, and audit trails.',
  },
];

export default function MarketingHomePage() {
  return (
    <div className="min-h-screen bg-canvas text-ink">
      <header className="sticky top-0 z-20 border-b border-line bg-white/85 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
          <Link href="/">
            <PulseDeckLogo />
          </Link>
          <nav className="hidden md:flex items-center gap-6 text-sm text-muted">
            <a href="#workflow" className="hover:text-ink transition-colors">
              Workflow
            </a>
            <a href="#features" className="hover:text-ink transition-colors">
              Features
            </a>
            <Link href="/privacy" className="hover:text-ink transition-colors">
              Privacy
            </Link>
          </nav>
          <div className="flex items-center gap-2">
            <Link
              href="/login"
              className="rounded-lg px-3.5 py-2 text-sm font-medium text-ink hover:bg-slate-100 transition-colors"
            >
              Sign in
            </Link>
            <Link
              href="/register"
              className="inline-flex items-center gap-1.5 rounded-lg bg-brand-600 px-4 py-2 text-sm font-medium text-white shadow-sm hover:bg-brand-700 transition-colors"
            >
              Get started
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </div>
      </header>

      <main>
        <section className="mx-auto max-w-6xl px-4 pb-16 pt-20 sm:px-6 sm:pt-24 text-center">
          <div className="inline-flex items-center gap-2 rounded-full border border-brand-100 bg-brand-50 px-3 py-1 text-xs font-medium text-brand-700">
            <span className="h-1.5 w-1.5 rounded-full bg-brand-600" />
            Official Meta Graph API • Facebook Pages & Instagram Professional
          </div>
          <h1 className="mx-auto mt-6 max-w-3xl text-4xl font-bold tracking-tight text-ink sm:text-5xl leading-[1.1]">
            Plan, create, approve, and publish social content with calm precision.
          </h1>
          <p className="mx-auto mt-5 max-w-2xl text-base text-muted sm:text-lg leading-relaxed">
            PulseDeck is a multi-tenant AI social media workspace built on Next.js, MongoDB, and
            durable background workers. Connect accounts, protect brand voice, schedule across
            timezones, and track real publishing outcomes.
          </p>
          <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
            <Link
              href="/register"
              className="inline-flex h-11 items-center gap-2 rounded-lg bg-brand-600 px-6 text-sm font-medium text-white shadow-sm hover:bg-brand-700 transition-colors"
            >
              Create workspace
              <ArrowRight className="h-4 w-4" />
            </Link>
            <Link
              href="/login"
              className="inline-flex h-11 items-center rounded-lg border border-line bg-white px-6 text-sm font-medium text-ink shadow-sm hover:bg-slate-50 transition-colors"
            >
              Open dashboard
            </Link>
          </div>

          <div
            id="workflow"
            className="mx-auto mt-16 grid max-w-5xl grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5"
          >
            {[
              '1. Connect Account',
              '2. Configure Brand',
              '3. Generate & Draft',
              '4. Approve & Schedule',
              '5. Publish & Analyze',
            ].map((step) => (
              <div
                key={step}
                className="flex items-center justify-center gap-1.5 rounded-xl border border-line bg-white px-3 py-3.5 text-xs font-semibold text-slate-700 shadow-card"
              >
                <CheckCircle2 className="h-3.5 w-3.5 text-brand-600 shrink-0" />
                <span>{step}</span>
              </div>
            ))}
          </div>
        </section>

        <section id="features" className="mx-auto max-w-6xl px-4 py-16 sm:px-6">
          <div className="mb-10 text-center">
            <h2 className="text-2xl font-semibold tracking-tight text-ink sm:text-3xl">
              Production-oriented architecture from day one
            </h2>
            <p className="mt-2 text-sm text-muted">
              Every workflow is backed by real MongoDB persistence, server-side authorization, and
              explicit error handling.
            </p>
          </div>
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {FEATURES.map((f) => {
              const Icon = f.icon;
              return (
                <div
                  key={f.title}
                  className="rounded-2xl border border-line bg-white p-6 shadow-card transition-shadow hover:shadow-md"
                >
                  <div className="mb-4 flex h-10 w-10 items-center justify-center rounded-xl bg-brand-50 text-brand-600">
                    <Icon className="h-5 w-5" />
                  </div>
                  <h3 className="text-sm font-semibold text-ink">{f.title}</h3>
                  <p className="mt-1.5 text-[13px] leading-relaxed text-muted">{f.body}</p>
                </div>
              );
            })}
          </div>
        </section>
      </main>

      <footer className="border-t border-line bg-white py-8">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-4 px-4 sm:flex-row sm:px-6">
          <PulseDeckLogo />
          <div className="flex items-center gap-5 text-xs text-muted">
            <Link href="/privacy" className="hover:text-ink">
              Privacy Policy
            </Link>
            <Link href="/data-deletion" className="hover:text-ink">
              Data Deletion
            </Link>
            <Link href="/login" className="hover:text-ink">
              Sign in
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
