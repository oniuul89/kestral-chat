'use client';

import React from 'react';
import { Check, Monitor, Moon, RotateCcw, Sun } from 'lucide-react';
import { useTheme } from '@/components/providers/ThemeProvider';
import {
  ACCENT_PALETTES,
  DEFAULT_WORKSPACE_PREFS,
  type BubbleStyle,
  type ChatDensity,
  type ChatTextScale,
} from '@/lib/messaging/preferences';
import type { ThemePreference } from '@/types/messaging';

interface SettingsAppearancePanelProps {
  themePreference: ThemePreference;
  username: string;
  onThemeChange: (next: ThemePreference) => void;
  onNotify: (title: string, tone?: 'info' | 'success' | 'error') => void;
}

export function SettingsAppearancePanel({
  themePreference,
  username,
  onThemeChange,
  onNotify,
}: SettingsAppearancePanelProps) {
  const { prefs, updatePrefs } = useTheme();

  const hasCustomAppearance =
    prefs.accent !== DEFAULT_WORKSPACE_PREFS.accent ||
    prefs.chatScale !== DEFAULT_WORKSPACE_PREFS.chatScale ||
    prefs.density !== DEFAULT_WORKSPACE_PREFS.density ||
    prefs.bubbleStyle !== DEFAULT_WORKSPACE_PREFS.bubbleStyle;

  const handleResetAppearance = () => {
    updatePrefs({
      accent: DEFAULT_WORKSPACE_PREFS.accent,
      chatScale: DEFAULT_WORKSPACE_PREFS.chatScale,
      density: DEFAULT_WORKSPACE_PREFS.density,
      bubbleStyle: DEFAULT_WORKSPACE_PREFS.bubbleStyle,
    });
    onNotify('Appearance reset to defaults', 'info');
  };

  const previewBubbleRadius =
    prefs.bubbleStyle === 'crisp' ? 'rounded-lg' : 'rounded-2xl';
  const previewPadding =
    prefs.density === 'compact' ? 'px-2.5 py-1.5' : 'px-3.5 py-2';
  const previewTextClass =
    prefs.chatScale === 'small'
      ? 'text-[13px]'
      : prefs.chatScale === 'large'
        ? 'text-[16px]'
        : 'text-[14.5px]';

  return (
    <div className="space-y-8">
      {/* Live Conversation Preview */}
      <section
        aria-label="Live Chat Preview"
        className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] overflow-hidden"
      >
        <div className="flex items-center justify-between gap-3 px-4 py-2.5 border-b border-[var(--border-hairline)] bg-[var(--bg-workspace)]">
          <div className="min-w-0">
            <p className="text-xs font-semibold text-[var(--text-primary)]">
              Live Chat Preview
            </p>
            <p className="text-[11px] text-[var(--text-muted)]">
              Updates immediately across all direct and group conversations
            </p>
          </div>
          {hasCustomAppearance && (
            <button
              type="button"
              onClick={handleResetAppearance}
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-surface)] text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors whitespace-nowrap shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Reset</span>
            </button>
          )}
        </div>

        <div className="p-4 sm:p-5 space-y-2.5 bg-[var(--bg-workspace)]">
          <div className="flex flex-col items-start gap-1 max-w-[85%]">
            <span className="text-[11px] font-semibold text-[var(--text-secondary)] ml-1">
              Maya Lin
            </span>
            <div
              className={`${previewBubbleRadius} ${previewPadding} ${previewTextClass} leading-[1.48] bg-[var(--accent-soft)] text-[var(--text-primary)] border border-[var(--accent-primary)]/40`}
            >
              Hey{' '}
              <span className="inline-block font-semibold rounded px-1 py-0.5 leading-tight bg-[var(--accent-primary)] text-white">
                @{username || 'you'}
              </span>
              , the updated theme looks super crisp!
            </div>
            <span className="text-[10px] font-mono-tabular text-[var(--text-muted)] ml-1">
              10:42 AM
            </span>
          </div>

          <div className="flex flex-col items-end gap-1 ml-auto max-w-[85%]">
            <div
              className={`${previewBubbleRadius} ${previewPadding} ${previewTextClass} leading-[1.48] bg-[var(--accent-primary)] text-white`}
            >
              Thanks! Everything feels clean and easy to read.
            </div>
            <span className="text-[10px] font-mono-tabular text-[var(--text-muted)] mr-1">
              10:43 AM · Read
            </span>
          </div>
        </div>
      </section>

      {/* Theme Mode */}
      <section aria-label="Theme Mode" className="space-y-3">
        <div>
          <h3 className="font-display text-sm font-semibold text-[var(--text-primary)]">
            Theme Mode
          </h3>
          <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
            Choose Light mode, Dark mode, or follow your operating system automatically.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {(
            [
              {
                id: 'light',
                label: 'Light',
                desc: 'Crisp bright surfaces',
                icon: Sun,
                previewBg: 'bg-[#F7F8FA]',
                previewSurface: 'bg-white border-[#E4E8EF]',
                previewLine: 'bg-[#CBD5E1]',
              },
              {
                id: 'dark',
                label: 'Dark',
                desc: 'Low-glare night slate',
                icon: Moon,
                previewBg: 'bg-[#0B0F17]',
                previewSurface: 'bg-[#161E2E] border-[#233044]',
                previewLine: 'bg-[#334155]',
              },
              {
                id: 'system',
                label: 'System',
                desc: 'Syncs with device',
                icon: Monitor,
                previewBg: 'bg-gradient-to-r from-[#F7F8FA] from-50% to-[#0B0F17] to-50%',
                previewSurface: 'bg-white/90 dark:bg-[#161E2E]/90 border-[#94A3B8]/40',
                previewLine: 'bg-[#64748B]/50',
              },
            ] as const
          ).map((opt) => {
            const Icon = opt.icon;
            const active = themePreference === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => onThemeChange(opt.id)}
                aria-pressed={active}
                className={`group text-left rounded-xl border p-3 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)] ${
                  active
                    ? 'border-[var(--accent-primary)] bg-[var(--accent-soft)]'
                    : 'border-[var(--border-hairline)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-surface)]'
                }`}
              >
                {/* Miniature Theme Wireframe */}
                <div
                  aria-hidden="true"
                  className={`h-14 rounded-lg border border-black/10 p-2 flex gap-1.5 overflow-hidden mb-3 ${opt.previewBg}`}
                >
                  <div className={`w-5 rounded-sm border ${opt.previewSurface}`} />
                  <div className="flex-1 flex flex-col justify-between py-0.5">
                    <div className={`h-2 w-3/4 rounded-sm ${opt.previewLine}`} />
                    <div className="flex justify-end">
                      <div className="h-3 w-10 rounded-sm bg-[var(--accent-primary)]" />
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <Icon
                      className={`w-4 h-4 shrink-0 ${
                        active ? 'text-[var(--accent-primary)]' : 'text-[var(--text-secondary)]'
                      }`}
                      aria-hidden="true"
                    />
                    <span className="text-xs font-semibold text-[var(--text-primary)] truncate">
                      {opt.label}
                    </span>
                  </div>
                  {active && (
                    <Check
                      className="w-3.5 h-3.5 text-[var(--accent-primary)] shrink-0"
                      aria-hidden="true"
                    />
                  )}
                </div>
                <p className="mt-1 text-[11px] text-[var(--text-muted)]">{opt.desc}</p>
              </button>
            );
          })}
        </div>
      </section>

      <hr className="border-[var(--border-hairline)]" />

      {/* Accent Color Palette */}
      <section aria-label="Accent Color" className="space-y-3">
        <div>
          <h3 className="font-display text-sm font-semibold text-[var(--text-primary)]">
            Accent Color
          </h3>
          <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
            Personalize your outgoing message bubbles, active navigation states, and buttons.
          </p>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
          {ACCENT_PALETTES.map((palette) => {
            const active = prefs.accent === palette.id;
            return (
              <button
                key={palette.id}
                type="button"
                onClick={() => updatePrefs({ accent: palette.id })}
                aria-pressed={active}
                className={`flex items-center justify-between gap-2.5 h-11 px-3 rounded-xl border text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)] ${
                  active
                    ? 'border-[var(--accent-primary)] bg-[var(--accent-soft)]'
                    : 'border-[var(--border-hairline)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-surface)]'
                }`}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <span
                    aria-hidden="true"
                    className="w-4 h-4 rounded-full shrink-0 ring-1 ring-black/10"
                    style={{ backgroundColor: palette.swatch }}
                  />
                  <span className="text-xs font-semibold text-[var(--text-primary)] truncate">
                    {palette.label}
                  </span>
                </span>
                {active && (
                  <Check
                    className="w-3.5 h-3.5 text-[var(--accent-primary)] shrink-0"
                    aria-hidden="true"
                  />
                )}
              </button>
            );
          })}
        </div>
      </section>

      <hr className="border-[var(--border-hairline)]" />

      {/* Chat Typography, Density & Bubble Geometry */}
      <section aria-label="Message Layout" className="grid sm:grid-cols-3 gap-5">
        <div className="space-y-2">
          <p className="text-xs font-semibold text-[var(--text-primary)]">Chat Text Size</p>
          <div className="grid grid-cols-3 gap-1 p-1 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)]">
            {(
              [
                { id: 'small', label: 'Small' },
                { id: 'default', label: 'Default' },
                { id: 'large', label: 'Large' },
              ] as { id: ChatTextScale; label: string }[]
            ).map((opt) => {
              const active = prefs.chatScale === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => updatePrefs({ chatScale: opt.id })}
                  aria-pressed={active}
                  className={`h-8 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-[var(--bg-workspace)] text-[var(--accent-primary)] font-semibold shadow-xs border border-[var(--border-hairline)]'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="space-y-2">
          <p className="text-xs font-semibold text-[var(--text-primary)]">Message Density</p>
          <div className="grid grid-cols-2 gap-1 p-1 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)]">
            {(
              [
                { id: 'cozy', label: 'Cozy' },
                { id: 'compact', label: 'Compact' },
              ] as { id: ChatDensity; label: string }[]
            ).map((opt) => {
              const active = prefs.density === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => updatePrefs({ density: opt.id })}
                  aria-pressed={active}
                  className={`h-8 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-[var(--bg-workspace)] text-[var(--accent-primary)] font-semibold shadow-xs border border-[var(--border-hairline)]'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="space-y-2">
          <p className="text-xs font-semibold text-[var(--text-primary)]">Bubble Corners</p>
          <div className="grid grid-cols-2 gap-1 p-1 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)]">
            {(
              [
                { id: 'rounded', label: 'Soft' },
                { id: 'crisp', label: 'Crisp' },
              ] as { id: BubbleStyle; label: string }[]
            ).map((opt) => {
              const active = prefs.bubbleStyle === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => updatePrefs({ bubbleStyle: opt.id })}
                  aria-pressed={active}
                  className={`h-8 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-[var(--bg-workspace)] text-[var(--accent-primary)] font-semibold shadow-xs border border-[var(--border-hairline)]'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>
      </section>
    </div>
  );
}
