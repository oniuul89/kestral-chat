'use client';

import React from 'react';
import { Database, FileArchive, HardDrive, Image as ImageIcon, MessageSquare } from 'lucide-react';
import {
  formatStorageBytes,
  type AdminDashboardMetrics,
} from '@/lib/admin/analytics';

interface AdminStorageSectionProps {
  metrics: AdminDashboardMetrics;
}

const CATEGORY_ICONS = {
  attachments: FileArchive,
  avatars: ImageIcon,
  messages: MessageSquare,
  records: Database,
};

export function AdminStorageSection({ metrics }: AdminStorageSectionProps) {
  const { storageSummary } = metrics;

  return (
    <div className="space-y-6" data-testid="admin-storage-section">
      {/* Storage Summary Banner */}
      <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-workspace)] p-5 sm:p-6 flex flex-col md:flex-row md:items-center justify-between gap-6">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2 text-xs font-semibold text-[var(--text-secondary)]">
            <HardDrive className="w-4 h-4 text-[var(--accent-primary)]" aria-hidden="true" />
            <span>Estimated Firestore Data Stored</span>
          </div>
          <p className="font-display text-3xl sm:text-4xl font-bold font-mono-tabular text-[var(--text-primary)] tracking-tight leading-none">
            {formatStorageBytes(storageSummary.totalBytes)}
          </p>
          <p className="text-xs text-[var(--text-muted)]">
            Combined footprint across user profiles, avatars, group spaces, persisted messages, and
            shared media files.
          </p>
        </div>

        <div className="grid grid-cols-2 gap-x-8 gap-y-3 text-xs border-t md:border-t-0 md:border-l border-[var(--border-hairline)] pt-4 md:pt-0 md:pl-8 shrink-0">
          <div>
            <p className="text-[var(--text-muted)]">Stored Files</p>
            <p className="font-mono-tabular text-base font-bold text-[var(--text-primary)] mt-0.5">
              {storageSummary.attachmentCount.toLocaleString()}
            </p>
          </div>
          <div>
            <p className="text-[var(--text-muted)]">Total Messages</p>
            <p className="font-mono-tabular text-base font-bold text-[var(--text-primary)] mt-0.5">
              {metrics.totalMessages.toLocaleString()}
            </p>
          </div>
        </div>
      </div>

      {/* Category Breakdown Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {storageSummary.categories.map((cat) => {
          const Icon = CATEGORY_ICONS[cat.id];
          return (
            <div
              key={cat.id}
              className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-workspace)] p-5 space-y-3"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[var(--text-secondary)]">
                  {cat.label}
                </span>
                <Icon className="w-4 h-4 text-[var(--accent-primary)] shrink-0" aria-hidden="true" />
              </div>
              <div className="flex items-baseline justify-between gap-2">
                <span className="font-display text-2xl font-bold font-mono-tabular text-[var(--text-primary)] leading-none">
                  {formatStorageBytes(cat.bytes)}
                </span>
                <span className="text-xs font-mono-tabular text-[var(--text-muted)]">
                  {cat.pct}%
                </span>
              </div>
              <div className="h-1.5 rounded-full bg-[var(--bg-surface)] overflow-hidden">
                <div
                  style={{ width: `${cat.bytes > 0 ? Math.max(4, cat.pct) : 0}%` }}
                  className="h-full rounded-full bg-[var(--accent-primary)]"
                />
              </div>
              <p className="text-[11px] text-[var(--text-muted)]">{cat.detail}</p>
            </div>
          );
        })}
      </div>

      {/* Largest Conversations Table */}
      <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-workspace)] overflow-hidden">
        <div className="px-5 py-4 border-b border-[var(--border-hairline)]">
          <h2 className="font-display text-sm font-semibold text-[var(--text-primary)]">
            Largest Conversations by Storage
          </h2>
          <p className="text-xs text-[var(--text-muted)]">
            Top threads ranked by total stored message and attachment volume
          </p>
        </div>

        {storageSummary.topConversations.length === 0 ? (
          <div className="p-10 text-center text-xs text-[var(--text-muted)]">
            No conversation data recorded yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[640px]">
              <thead>
                <tr className="border-b border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                  <th className="py-3 px-5">Conversation</th>
                  <th className="py-3 px-4">Type</th>
                  <th className="py-3 px-4 text-right">Members</th>
                  <th className="py-3 px-4 text-right">Messages</th>
                  <th className="py-3 px-4 text-right">Files</th>
                  <th className="py-3 px-5 text-right">Estimated Size</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-hairline)] text-sm">
                {storageSummary.topConversations.map((item) => (
                  <tr key={item.id} className="hover:bg-[var(--bg-canvas)]/70 transition-colors">
                    <td className="py-3 px-5 font-medium text-[var(--text-primary)] truncate max-w-[260px]">
                      {item.title}
                    </td>
                    <td className="py-3 px-4 text-xs capitalize text-[var(--text-secondary)]">
                      {item.type}
                    </td>
                    <td className="py-3 px-4 text-right text-xs font-mono-tabular text-[var(--text-secondary)]">
                      {item.memberCount.toLocaleString()}
                    </td>
                    <td className="py-3 px-4 text-right text-xs font-mono-tabular text-[var(--text-secondary)]">
                      {item.messageCount.toLocaleString()}
                    </td>
                    <td className="py-3 px-4 text-right text-xs font-mono-tabular text-[var(--text-secondary)]">
                      {item.attachmentCount.toLocaleString()}
                    </td>
                    <td className="py-3 px-5 text-right text-xs font-mono-tabular font-semibold text-[var(--text-primary)]">
                      {formatStorageBytes(item.totalBytes)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
