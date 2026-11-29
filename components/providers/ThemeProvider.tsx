'use client';

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useSyncExternalStore,
} from 'react';
import { MotionConfig } from 'motion/react';
import {
  DEFAULT_WORKSPACE_PREFS,
  getAccentPalette,
  parseWorkspacePreferences,
  type WorkspacePreferences,
} from '@/lib/messaging/preferences';
import type { ThemePreference } from '@/types/messaging';

interface ThemeContextValue {
  theme: ThemePreference;
  resolvedTheme: 'light' | 'dark';
  setTheme: (next: ThemePreference) => void;
  toggleTheme: () => void;
  prefs: WorkspacePreferences;
  updatePrefs: (patch: Partial<WorkspacePreferences>) => void;
  resetPrefs: () => void;
}

const ThemeContext = createContext<ThemeContextValue>({
  theme: 'light',
  resolvedTheme: 'light',
  setTheme: () => {},
  toggleTheme: () => {},
  prefs: DEFAULT_WORKSPACE_PREFS,
  updatePrefs: () => {},
  resetPrefs: () => {},
});

const THEME_EVENT = 'kestrel-theme-change';
const PREFS_STORAGE_KEY = 'kestrel-workspace-prefs';
const PREFS_EVENT = 'kestrel-prefs-change';

function subscribeTheme(callback: () => void) {
  window.addEventListener('storage', callback);
  window.addEventListener(THEME_EVENT, callback);
  return () => {
    window.removeEventListener('storage', callback);
    window.removeEventListener(THEME_EVENT, callback);
  };
}

function getThemeSnapshot(): ThemePreference {
  try {
    const saved = window.localStorage.getItem('kestrel-theme');
    if (saved === 'dark' || saved === 'light' || saved === 'system') return saved;
  } catch {
    // Ignore restricted storage
  }
  return 'light';
}

function getThemeServerSnapshot(): ThemePreference {
  return 'light';
}

function subscribePrefs(callback: () => void) {
  window.addEventListener('storage', callback);
  window.addEventListener(PREFS_EVENT, callback);
  return () => {
    window.removeEventListener('storage', callback);
    window.removeEventListener(PREFS_EVENT, callback);
  };
}

function getPrefsRawSnapshot(): string {
  try {
    return window.localStorage.getItem(PREFS_STORAGE_KEY) || '';
  } catch {
    return '';
  }
}

function getPrefsRawServerSnapshot(): string {
  return '';
}

function subscribeSystemDark(callback: () => void) {
  const mql = window.matchMedia('(prefers-color-scheme: dark)');
  mql.addEventListener('change', callback);
  return () => mql.removeEventListener('change', callback);
}

function getSystemDarkSnapshot(): boolean {
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const theme = useSyncExternalStore(
    subscribeTheme,
    getThemeSnapshot,
    getThemeServerSnapshot
  );
  const systemDark = useSyncExternalStore(
    subscribeSystemDark,
    getSystemDarkSnapshot,
    () => false
  );
  const rawPrefs = useSyncExternalStore(
    subscribePrefs,
    getPrefsRawSnapshot,
    getPrefsRawServerSnapshot
  );

  const resolvedTheme: 'light' | 'dark' = useMemo(
    () => (theme === 'system' ? (systemDark ? 'dark' : 'light') : theme),
    [theme, systemDark]
  );

  const prefs = useMemo(() => parseWorkspacePreferences(rawPrefs), [rawPrefs]);

  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('dark', resolvedTheme === 'dark');

    const palette = getAccentPalette(prefs.accent);
    const tokens = resolvedTheme === 'dark' ? palette.dark : palette.light;
    root.style.setProperty('--accent-primary', tokens.primary);
    root.style.setProperty('--accent-primary-hover', tokens.hover);
    root.style.setProperty('--accent-soft', tokens.soft);

    root.setAttribute('data-chat-scale', prefs.chatScale);
    root.setAttribute('data-chat-density', prefs.density);
    root.setAttribute('data-bubble-style', prefs.bubbleStyle);
  }, [resolvedTheme, prefs.accent, prefs.chatScale, prefs.density, prefs.bubbleStyle]);

  useEffect(() => {
    if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
      navigator.serviceWorker
        .register('/sw.js', { updateViaCache: 'none' })
        .then((reg) => reg.update().catch(() => undefined))
        .catch(() => undefined);
    }
  }, []);

  const setTheme = useCallback((next: ThemePreference) => {
    try {
      window.localStorage.setItem('kestrel-theme', next);
      window.dispatchEvent(new Event(THEME_EVENT));
    } catch {
      // Ignore storage errors in restricted contexts
    }
  }, []);

  const toggleTheme = useCallback(() => {
    const next: ThemePreference = resolvedTheme === 'dark' ? 'light' : 'dark';
    setTheme(next);
  }, [resolvedTheme, setTheme]);

  const updatePrefs = useCallback((patch: Partial<WorkspacePreferences>) => {
    try {
      const current = parseWorkspacePreferences(window.localStorage.getItem(PREFS_STORAGE_KEY));
      const next: WorkspacePreferences = { ...current, ...patch };
      window.localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(next));
      window.dispatchEvent(new Event(PREFS_EVENT));
    } catch {
      // Ignore storage errors in restricted contexts
    }
  }, []);

  const resetPrefs = useCallback(() => {
    try {
      window.localStorage.removeItem(PREFS_STORAGE_KEY);
      window.dispatchEvent(new Event(PREFS_EVENT));
    } catch {
      // Ignore storage errors in restricted contexts
    }
  }, []);

  return (
    <ThemeContext.Provider
      value={{ theme, resolvedTheme, setTheme, toggleTheme, prefs, updatePrefs, resetPrefs }}
    >
      <MotionConfig reducedMotion="user">{children}</MotionConfig>
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  return useContext(ThemeContext);
}
