'use client';

import React from 'react';
import { motion } from 'motion/react';
import { CheckCheck, Moon, ShieldCheck, Sun } from 'lucide-react';
import { KestrelLogo } from '@/components/brand/KestrelLogo';
import { useTheme } from '@/components/providers/ThemeProvider';

interface AuthShellProps {
  title?: string;
  subtitle?: string;
  children: React.ReactNode;
}

export function AuthShell({ title, subtitle, children }: AuthShellProps) {
  const { resolvedTheme, toggleTheme } = useTheme();

  return (
    <div className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)] grid lg:grid-cols-[minmax(420px,0.92fr)_1.08fr]">
      {/* Left Brand Showcase Column */}
      <aside className="hidden lg:flex flex-col justify-between p-10 xl:p-12 border-r border-[var(--border-hairline)] bg-[var(--bg-workspace)]">
        <div className="flex items-center justify-between">
          <KestrelLogo size={32} showWordmark />
          <button
            type="button"
            onClick={toggleTheme}
            aria-label={`Switch to ${resolvedTheme === 'dark' ? 'light' : 'dark'} mode`}
            className="w-9 h-9 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] flex items-center justify-center text-[var(--text-secondary)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)] transition-colors"
          >
            {resolvedTheme === 'dark' ? (
              <Sun className="w-4 h-4" aria-hidden="true" />
            ) : (
              <Moon className="w-4 h-4" aria-hidden="true" />
            )}
          </button>
        </div>

        <div className="space-y-8 my-auto py-8 max-w-md">
          <div className="space-y-3.5">
            <h2 className="font-display text-3xl xl:text-4xl font-bold tracking-tight leading-[1.12] text-[var(--text-primary)] text-balance">
              Quiet clarity for every conversation.
            </h2>
            <p className="text-sm leading-relaxed text-[var(--text-secondary)]">
              Instant direct threads, voice notes, durable read receipts, and focused group spaces engineered without visual clutter.
            </p>
          </div>

          {/* Calm Thread Preview */}
          <div
            aria-hidden="true"
            className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-4 space-y-3.5"
          >
            <div className="flex items-center justify-between pb-2.5 border-b border-[var(--border-hairline)]">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="w-7 h-7 rounded-full bg-[var(--accent-soft)] text-[var(--accent-primary)] font-display text-xs font-bold flex items-center justify-center shrink-0">
                  ML
                </span>
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-[var(--text-primary)] truncate">
                    Maya Lin
                  </p>
                  <p className="text-[11px] text-[var(--text-muted)] truncate">
                    Product Design
                  </p>
                </div>
              </div>
              <span className="text-[11px] font-mono-tabular text-[var(--text-muted)] shrink-0">
                10:43 AM
              </span>
            </div>

            <div className="space-y-2.5">
              <div className="max-w-[85%] rounded-2xl rounded-tl-sm border border-[var(--border-hairline)] bg-[var(--bg-workspace)] px-3.5 py-2.5 text-xs leading-relaxed text-[var(--text-primary)]">
                Uploaded the final audio notes and schedule for Friday&apos;s release.
              </div>
              <div className="flex justify-end">
                <div className="max-w-[85%] rounded-2xl rounded-tr-sm bg-[var(--accent-primary)] px-3.5 py-2.5 text-xs leading-relaxed text-white">
                  <span>Got them — reviewing the timeline now.</span>
                  <span className="mt-1 flex items-center justify-end gap-1 text-[10px] text-white/80 font-mono-tabular">
                    <span>10:43</span>
                    <CheckCheck className="w-3 h-3" />
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>

        <div className="flex items-start gap-2.5 pt-4 border-t border-[var(--border-hairline)] text-xs text-[var(--text-secondary)]">
          <ShieldCheck
            className="w-4 h-4 text-[var(--accent-primary)] shrink-0 mt-0.5"
            aria-hidden="true"
          />
          <span className="leading-relaxed">
            Protected by Firebase Authentication and Cloud Firestore security rules enforcing verified membership on every message.
          </span>
        </div>
      </aside>

      {/* Main Right Auth Column */}
      <main className="flex flex-col justify-center items-center px-5 py-8 sm:px-10">
        <div className="w-full max-w-[440px]">
          <div className="flex items-center justify-between mb-6 lg:hidden">
            <KestrelLogo size={28} showWordmark />
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={`Switch to ${resolvedTheme === 'dark' ? 'light' : 'dark'} mode`}
              className="w-10 h-10 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-workspace)] flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors"
            >
              {resolvedTheme === 'dark' ? (
                <Sun className="w-4 h-4" aria-hidden="true" />
              ) : (
                <Moon className="w-4 h-4" aria-hidden="true" />
              )}
            </button>
          </div>

          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
            className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-workspace)] p-6 sm:p-8 shadow-sm"
          >
            {title && (
              <div className="mb-6">
                <h1 className="font-display text-2xl font-bold tracking-tight text-[var(--text-primary)]">
                  {title}
                </h1>
                {subtitle && (
                  <p className="mt-1.5 text-sm text-[var(--text-secondary)]">{subtitle}</p>
                )}
              </div>
            )}
            {children}
          </motion.div>
        </div>
      </main>
    </div>
  );
}
