import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'PulseDeck — AI Social Media Management Platform',
  description:
    'Multi-tenant AI-powered social media management SaaS for Facebook Pages and Instagram Professional accounts.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-canvas text-ink font-sans">{children}</body>
    </html>
  );
}
