'use client';

import React, { useState } from 'react';
import { Users } from 'lucide-react';
import { isSafeAvatarUrl } from '@/lib/messaging/avatar';

interface UserAvatarProps {
  name: string;
  avatarUrl?: string | null;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  isOnline?: boolean;
  isGroup?: boolean;
  className?: string;
}

const SIZE_MAP = {
  xs: 'w-6 h-6 text-[10px]',
  sm: 'w-8 h-8 text-xs',
  md: 'w-10 h-10 text-sm',
  lg: 'w-12 h-12 text-base',
  xl: 'w-16 h-16 text-xl',
};

const DOT_MAP = {
  xs: 'w-2 h-2 border',
  sm: 'w-2.5 h-2.5 border-[1.5px]',
  md: 'w-3 h-3 border-2',
  lg: 'w-3.5 h-3.5 border-2',
  xl: 'w-4 h-4 border-2',
};

const PALETTE = [
  'bg-slate-200 text-slate-800 dark:bg-slate-700 dark:text-slate-100',
  'bg-blue-100 text-blue-900 dark:bg-blue-900/60 dark:text-blue-100',
  'bg-emerald-100 text-emerald-900 dark:bg-emerald-900/60 dark:text-emerald-100',
  'bg-amber-100 text-amber-900 dark:bg-amber-900/60 dark:text-amber-100',
  'bg-indigo-100 text-indigo-900 dark:bg-indigo-900/60 dark:text-indigo-100',
];

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function getToneIndex(name: string): number {
  let sum = 0;
  for (let i = 0; i < name.length; i += 1) sum += name.charCodeAt(i);
  return sum % PALETTE.length;
}

export function UserAvatar({
  name,
  avatarUrl,
  size = 'md',
  isOnline = false,
  isGroup = false,
  className = '',
}: UserAvatarProps) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const dims = SIZE_MAP[size];
  const dotDims = DOT_MAP[size];
  const tone = PALETTE[getToneIndex(name)];

  const safeSrc =
    avatarUrl && avatarUrl !== failedUrl && isSafeAvatarUrl(avatarUrl) ? avatarUrl : null;

  return (
    <div className={`relative inline-flex shrink-0 ${className}`}>
      {safeSrc ? (
        <img
          src={safeSrc}
          alt={name}
          referrerPolicy="no-referrer"
          onError={() => setFailedUrl(avatarUrl ?? null)}
          className={`${dims} rounded-full object-cover border border-[var(--border-hairline)] bg-[var(--bg-surface)]`}
        />
      ) : (
        <div
          aria-label={name}
          className={`${dims} ${tone} rounded-full flex items-center justify-center font-semibold tracking-tight select-none border border-[var(--border-hairline)]`}
        >
          {isGroup ? (
            <Users className="w-1/2 h-1/2 opacity-80" aria-hidden="true" />
          ) : (
            <span>{getInitials(name)}</span>
          )}
        </div>
      )}
      {isOnline && !isGroup && (
        <span
          aria-label="Online"
          title="Online"
          className={`absolute bottom-0 right-0 ${dotDims} rounded-full bg-[var(--status-online)] border-[var(--bg-workspace)]`}
        />
      )}
    </div>
  );
}
