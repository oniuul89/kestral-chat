'use client';

import React from 'react';

interface KestrelLogoProps {
  size?: number;
  showWordmark?: boolean;
  className?: string;
}

export function KestrelLogo({
  size = 32,
  showWordmark = false,
  className = '',
}: KestrelLogoProps) {
  return (
    <div className={`inline-flex items-center gap-2.5 shrink-0 select-none ${className}`}>
      <svg
        width={size}
        height={size}
        viewBox="0 0 64 64"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        className="shrink-0"
      >
        <rect width="64" height="64" rx="16" fill="var(--accent-primary)" />
        <path d="M17 20.5L48 28.5L31.5 35.2L24.5 46L17 20.5Z" fill="#FFFFFF" />
        <path d="M31.5 35.2L48 28.5L28.5 48.2L31.5 35.2Z" fill="#BFDBFE" />
      </svg>
      {showWordmark && (
        <span className="font-display text-lg font-bold tracking-tight text-[var(--text-primary)] whitespace-nowrap">
          Kestrel
        </span>
      )}
    </div>
  );
}
