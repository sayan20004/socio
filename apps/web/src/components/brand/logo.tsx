import React from 'react';
import { cn } from '@/lib/utils';

export function PulseDeckLogo({ className }: { className?: string }) {
  return (
    <div className={cn('inline-flex items-center gap-2.5', className)}>
      <svg
        width="30"
        height="30"
        viewBox="0 0 32 32"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
      >
        <rect width="32" height="32" rx="9" fill="#4F46E5" />
        <path
          d="M8.5 17.5H12L14.5 10.5L17.8 21.5L20.3 15H23.5"
          stroke="white"
          strokeWidth="2.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      <span className="text-[15px] font-semibold tracking-tight text-ink">
        Pulse<span className="text-brand-600">Deck</span>
      </span>
    </div>
  );
}

export function PlatformPill({
  provider,
  size = 'sm',
}: {
  provider: 'facebook' | 'instagram';
  size?: 'xs' | 'sm';
}) {
  const isFb = provider === 'facebook';
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full font-medium',
        size === 'xs' ? 'px-1.5 py-0.5 text-[10px]' : 'px-2.5 py-0.5 text-[11px]',
        isFb
          ? 'bg-blue-50 text-blue-700 border border-blue-200'
          : 'bg-pink-50 text-pink-700 border border-pink-200'
      )}
    >
      <span
        className={cn(
          'inline-block h-1.5 w-1.5 rounded-full',
          isFb ? 'bg-blue-600' : 'bg-pink-600'
        )}
      />
      {isFb ? 'Facebook' : 'Instagram'}
    </span>
  );
}
