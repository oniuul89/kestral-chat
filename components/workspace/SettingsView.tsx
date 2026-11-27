'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
  Bell,
  Camera,
  ExternalLink,
  Loader2,
  LogOut,
  Monitor,
  Moon,
  ShieldCheck,
  Sun,
  Trash2,
} from 'lucide-react';
import { UserAvatar } from '@/components/ui/UserAvatar';
import { PWAInstallButton } from '@/components/pwa/PWAInstallButton';
import { useTheme } from '@/components/providers/ThemeProvider';
import {
  BLUEPRINT_LIMITS,
  normalizeUsernameInput,
  updateUserProfile,
  updateUserSettings,
} from '@/lib/firebase/messaging';
import { processAvatarImageFile } from '@/lib/messaging/avatar';
import {
  classifyHostEnvironment,
  getNotificationEnvStatus,
  playMessageAlertSound,
  showDesktopNotification,
  unlockAlertAudio,
  type HostEnvironmentKind,
  type NotificationEnvStatus,
} from '@/lib/messaging/alerts';
import type { ThemePreference, UserProfile, UserSettings } from '@/types/messaging';

interface SettingsViewProps {
  user: UserProfile;
  settings: UserSettings;
  onUserUpdated: (user: UserProfile) => void;
  onSettingsUpdated: (settings: UserSettings) => void;
  onSignOut: () => void;
  signingOut?: boolean;
  onNotify: (title: string, tone?: 'info' | 'success' | 'error') => void;
}

export function SettingsView({
  user,
  settings,
  onUserUpdated,
  onSettingsUpdated,
  onSignOut,
  signingOut = false,
  onNotify,
}: SettingsViewProps) {
  const { setTheme } = useTheme();
  const avatarInputRef = useRef<HTMLInputElement>(null);

  const [displayName, setDisplayName] = useState(user.displayName);
  const [username, setUsername] = useState(user.username);
  const [bio, setBio] = useState(user.bio);
  const [avatarUrl, setAvatarUrl] = useState<string | null>(user.avatarUrl);
  const [savingProfile, setSavingProfile] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);

  const [notifEnvStatus, setNotifEnvStatus] = useState<NotificationEnvStatus>(() =>
    getNotificationEnvStatus()
  );
  const [hostEnv] = useState<HostEnvironmentKind>(() =>
    typeof window !== 'undefined' ? classifyHostEnvironment(window.location.hostname) : 'dev-preview'
  );
  const appOrigin = typeof window !== 'undefined' ? window.location.origin : '';

  useEffect(() => {
    const refresh = () => setNotifEnvStatus(getNotificationEnvStatus());
    refresh();
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);

    let permStatus: PermissionStatus | null = null;
    if (typeof navigator !== 'undefined' && navigator.permissions?.query) {
      navigator.permissions
        .query({ name: 'notifications' as PermissionName })
        .then((status) => {
          permStatus = status;
          status.onchange = refresh;
        })
        .catch(() => undefined);
    }

    return () => {
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
      if (permStatus) permStatus.onchange = null;
    };
  }, []);

  const handleAvatarUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadingAvatar(true);
    try {
      const dataUrl = await processAvatarImageFile(file);
      const updated = await updateUserProfile(user.id, user, {
        displayName: displayName.trim() || user.displayName,
        username: normalizeUsernameInput(username || user.username),
        bio,
        avatarUrl: dataUrl,
      });
      setAvatarUrl(updated.avatarUrl);
      onUserUpdated(updated);
      onNotify('Profile photo updated', 'success');
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Could not update profile photo',
        'error'
      );
    } finally {
      setUploadingAvatar(false);
    }
  };

  const handleRemoveAvatar = async () => {
    if (!avatarUrl || uploadingAvatar) return;
    setUploadingAvatar(true);
    try {
      const updated = await updateUserProfile(user.id, user, {
        displayName: displayName.trim() || user.displayName,
        username: normalizeUsernameInput(username || user.username),
        bio,
        avatarUrl: null,
      });
      setAvatarUrl(null);
      onUserUpdated(updated);
      onNotify('Profile photo removed', 'info');
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Could not remove profile photo',
        'error'
      );
    } finally {
      setUploadingAvatar(false);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingProfile(true);
    try {
      const updated = await updateUserProfile(user.id, user, {
        displayName,
        username: normalizeUsernameInput(username),
        bio,
        avatarUrl,
      });
      onUserUpdated(updated);
      onNotify('Profile updated', 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not update profile', 'error');
    } finally {
      setSavingProfile(false);
    }
  };

  const patchSettings = async (patch: Partial<Omit<UserSettings, 'userId'>>) => {
    try {
      const next = await updateUserSettings(user.id, settings, patch);
      onSettingsUpdated(next);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not save settings', 'error');
    }
  };

  const handleThemeChange = async (next: ThemePreference) => {
    setTheme(next);
    await patchSettings({ theme: next });
  };

  const handleRequestBrowserNotifications = async () => {
    unlockAlertAudio();
    const currentStatus = getNotificationEnvStatus();
    setNotifEnvStatus(currentStatus);

    if (currentStatus === 'unsupported') {
      onNotify('Browser notifications are not supported in this browser.', 'error');
      return;
    }

    if (currentStatus === 'iframe-restricted') {
      await patchSettings({
        notificationPreferences: { ...settings.notificationPreferences, browser: true },
      });
      onNotify(
        'Saved! Open Kestrel in a full browser tab to allow OS popups (embedded previews block browser permission prompts).',
        'info'
      );
      return;
    }

    if (currentStatus === 'denied') {
      await patchSettings({
        notificationPreferences: { ...settings.notificationPreferences, browser: true },
      });
      onNotify(
        'Notifications are blocked in your browser. Click the site icon in the address bar → Notifications → Allow.',
        'info'
      );
      return;
    }

    if (currentStatus === 'granted') {
      await patchSettings({
        notificationPreferences: { ...settings.notificationPreferences, browser: true },
      });
      onNotify('Desktop notifications enabled', 'success');
      return;
    }

    try {
      const perm = await Notification.requestPermission();
      const nextStatus = getNotificationEnvStatus();
      setNotifEnvStatus(nextStatus);
      if (perm === 'granted') {
        await patchSettings({
          notificationPreferences: { ...settings.notificationPreferences, browser: true },
        });
        playMessageAlertSound();
        onNotify('Desktop notifications enabled', 'success');
      } else {
        await patchSettings({
          notificationPreferences: { ...settings.notificationPreferences, browser: true },
        });
        onNotify(
          nextStatus === 'iframe-restricted'
            ? 'Open Kestrel in a full browser tab to allow OS notification popups.'
            : 'Browser blocked the prompt — allow notifications from your browser address bar site settings.',
          'info'
        );
      }
    } catch {
      onNotify('Could not request notification permission here — open Kestrel in a full tab.', 'info');
    }
  };

  const handleTestNotification = () => {
    unlockAlertAudio();
    if (settings.notificationPreferences.sound) {
      playMessageAlertSound();
    }
    if (notifEnvStatus === 'granted' && settings.notificationPreferences.browser) {
      showDesktopNotification({
        title: 'Kestrel Alerts Ready',
        body: 'Incoming calls and messages will notify you even when you work in another tab.',
        tag: 'kestrel-test-alert',
        renotify: true,
      });
      onNotify('Test desktop notification and sound sent', 'success');
      return;
    }
    onNotify(
      notifEnvStatus === 'iframe-restricted'
        ? 'Alert sound played! Open Kestrel in a full tab to test OS popups.'
        : 'Alert sound played!',
      'success'
    );
  };

  return (
    <div className="flex-1 h-full overflow-y-auto bg-[var(--bg-workspace)] px-4 sm:px-8 py-6 pb-24 md:pb-8">
      <div className="max-w-3xl mx-auto space-y-8">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="font-display text-2xl font-bold text-[var(--text-primary)]">
              Settings &amp; Preferences
            </h1>
            <p className="mt-1 text-sm text-[var(--text-secondary)]">
              Manage your profile, appearance, notifications, and privacy.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <PWAInstallButton />
            <button
              type="button"
              onClick={onSignOut}
              disabled={signingOut}
              className="inline-flex items-center gap-2 rounded-lg border border-[var(--border-hairline)] px-3.5 py-2 text-xs font-semibold text-[var(--status-danger)] hover:bg-[var(--status-danger)]/10 transition-colors disabled:opacity-55 whitespace-nowrap shrink-0"
            >
              {signingOut ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              <span>{signingOut ? 'Signing out…' : 'Sign out'}</span>
            </button>
          </div>
        </div>

        {/* Profile Form */}
        <section className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-5 sm:p-6 space-y-5">
          <h2 className="font-display text-base font-semibold text-[var(--text-primary)]">
            Profile Identity
          </h2>

          <form onSubmit={handleSaveProfile} className="space-y-4">
            <div className="flex flex-wrap items-center gap-4">
              <button
                type="button"
                onClick={() => avatarInputRef.current?.click()}
                disabled={uploadingAvatar}
                aria-label="Change profile photo"
                title="Change profile photo"
                className="relative group rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)] disabled:opacity-60"
              >
                <UserAvatar name={displayName || user.displayName} avatarUrl={avatarUrl} size="xl" />
                <span className="absolute -bottom-0.5 -right-0.5 w-6 h-6 rounded-full bg-[var(--accent-primary)] text-white flex items-center justify-center ring-2 ring-[var(--bg-canvas)] shadow-xs group-hover:scale-105 transition-transform">
                  {uploadingAvatar ? (
                    <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
                  ) : (
                    <Camera className="w-3 h-3" aria-hidden="true" />
                  )}
                </span>
              </button>
              <div className="min-w-0 space-y-1.5">
                <input
                  ref={avatarInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  onChange={handleAvatarUpload}
                  className="hidden"
                />
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => avatarInputRef.current?.click()}
                    disabled={uploadingAvatar}
                    className="inline-flex items-center gap-2 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-workspace)] px-3.5 py-2 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-surface)] disabled:opacity-60 transition-colors"
                  >
                    {uploadingAvatar ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                    ) : (
                      <Camera className="w-3.5 h-3.5" aria-hidden="true" />
                    )}
                    <span>
                      {uploadingAvatar
                        ? 'Saving photo…'
                        : avatarUrl
                          ? 'Change photo'
                          : 'Add photo'}
                    </span>
                  </button>
                  {avatarUrl && (
                    <button
                      type="button"
                      onClick={() => void handleRemoveAvatar()}
                      disabled={uploadingAvatar}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] px-3 py-2 text-xs font-medium text-[var(--status-danger)] hover:bg-[var(--status-danger)]/10 disabled:opacity-60 transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Remove</span>
                    </button>
                  )}
                </div>
                <p className="text-[11px] text-[var(--text-muted)]">
                  {user.email} · PNG, JPG, WebP, or GIF up to 8 MB
                </p>
              </div>
            </div>

            <div className="grid sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="settings-name" className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                  Display name
                </label>
                <input
                  id="settings-name"
                  type="text"
                  maxLength={BLUEPRINT_LIMITS.DISPLAY_NAME_MAX}
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  required
                  className="w-full h-10 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-workspace)] px-3 text-sm text-[var(--text-primary)]"
                />
              </div>
              <div>
                <label htmlFor="settings-username" className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                  Username
                </label>
                <input
                  id="settings-username"
                  type="text"
                  maxLength={BLUEPRINT_LIMITS.USERNAME_MAX}
                  value={username}
                  onChange={(e) => setUsername(e.target.value.toLowerCase())}
                  required
                  className="w-full h-10 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-workspace)] px-3 text-sm text-[var(--text-primary)]"
                />
              </div>
            </div>

            <div>
              <label htmlFor="settings-bio" className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                Bio
              </label>
              <textarea
                id="settings-bio"
                rows={2}
                maxLength={BLUEPRINT_LIMITS.BIO_MAX}
                value={bio}
                onChange={(e) => setBio(e.target.value)}
                className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-workspace)] px-3 py-2 text-sm text-[var(--text-primary)] resize-none"
              />
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={savingProfile}
                className="h-10 px-5 rounded-lg bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-white text-xs font-semibold inline-flex items-center gap-2 disabled:opacity-60"
              >
                {savingProfile && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />}
                Save Profile
              </button>
            </div>
          </form>
        </section>

        {/* Appearance */}
        <section className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-5 sm:p-6 space-y-4">
          <h2 className="font-display text-base font-semibold text-[var(--text-primary)]">
            Appearance
          </h2>
          <div className="grid grid-cols-3 gap-2.5">
            {(
              [
                { id: 'light', label: 'Light', icon: Sun },
                { id: 'dark', label: 'Dark', icon: Moon },
                { id: 'system', label: 'System', icon: Monitor },
              ] as const
            ).map((opt) => {
              const Icon = opt.icon;
              const active = settings.theme === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => handleThemeChange(opt.id)}
                  className={`flex items-center justify-center gap-2 h-11 rounded-xl border text-xs font-semibold transition-colors ${
                    active
                      ? 'border-[var(--accent-primary)] bg-[var(--accent-soft)] text-[var(--accent-primary)]'
                      : 'border-[var(--border-hairline)] bg-[var(--bg-workspace)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <Icon className="w-4 h-4" aria-hidden="true" />
                  <span>{opt.label}</span>
                </button>
              );
            })}
          </div>
        </section>

        {/* Privacy */}
        <section className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-5 sm:p-6 space-y-4">
          <h2 className="font-display text-base font-semibold text-[var(--text-primary)]">
            Privacy Controls
          </h2>
          <div className="divide-y divide-[var(--border-hairline)]">
            {(
              [
                {
                  key: 'showOnline',
                  title: 'Show online status',
                  desc: 'Allow contacts and conversation members to see when you are connected.',
                },
                {
                  key: 'showLastSeen',
                  title: 'Show last active timestamp',
                  desc: 'Display your last active time when offline.',
                },
                {
                  key: 'readReceipts',
                  title: 'Send read receipts',
                  desc: 'Let senders know when you have viewed their messages.',
                },
                {
                  key: 'discoverableByUsername',
                  title: 'Discoverable in username search',
                  desc: 'Allow other users to find your profile by @username.',
                },
              ] as const
            ).map((item) => {
              const enabled = settings.privacyPreferences[item.key];
              return (
                <div key={item.key} className="flex items-center justify-between gap-4 py-3 first:pt-0 last:pb-0">
                  <div>
                    <p className="text-sm font-medium text-[var(--text-primary)]">{item.title}</p>
                    <p className="text-xs text-[var(--text-muted)]">{item.desc}</p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={enabled}
                    aria-label={item.title}
                    onClick={() =>
                      patchSettings({
                        privacyPreferences: {
                          ...settings.privacyPreferences,
                          [item.key]: !enabled,
                        },
                      })
                    }
                    className={`relative w-11 h-6 rounded-full transition-colors shrink-0 ${
                      enabled ? 'bg-[var(--accent-primary)]' : 'bg-slate-300 dark:bg-slate-700'
                    }`}
                  >
                    <span
                      className={`block w-5 h-5 rounded-full bg-white shadow-xs transition-transform ${
                        enabled ? 'translate-x-5.5' : 'translate-x-0.5'
                      }`}
                    />
                  </button>
                </div>
              );
            })}
          </div>
        </section>

        {/* Notifications */}
        <section className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-display text-base font-semibold text-[var(--text-primary)]">
              Notifications
            </h2>
            <div className="flex flex-wrap items-center gap-2">
              {(notifEnvStatus === 'granted' || settings.notificationPreferences.sound) && (
                <button
                  type="button"
                  onClick={handleTestNotification}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-workspace)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-surface)]"
                >
                  <Bell className="w-3.5 h-3.5" aria-hidden="true" />
                  Test Alert
                </button>
              )}
              {notifEnvStatus === 'prompt' && (
                <button
                  type="button"
                  onClick={handleRequestBrowserNotifications}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] px-3 py-1.5 text-xs font-semibold text-white transition-colors"
                >
                  <Bell className="w-3.5 h-3.5" aria-hidden="true" />
                  Allow Browser Alerts
                </button>
              )}
              {notifEnvStatus === 'iframe-restricted' && (
                <a
                  href={typeof window !== 'undefined' ? window.location.href : '/'}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] px-3 py-1.5 text-xs font-semibold text-white transition-colors"
                >
                  <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                  Open in Full Tab
                </a>
              )}
            </div>
          </div>

          {notifEnvStatus === 'iframe-restricted' && (
            <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--accent-soft)] px-3.5 py-2.5 text-xs text-[var(--text-primary)] leading-relaxed">
              Browser security blocks desktop notification permission prompts inside embedded previews. Click{' '}
              <strong className="font-semibold">Open in Full Tab</strong> above to allow OS popups — call ringtones and message sounds already work here.
            </div>
          )}

          {notifEnvStatus === 'denied' && (
            <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--status-warning)]/12 px-3.5 py-2.5 text-xs text-[var(--text-primary)] leading-relaxed">
              Desktop notifications are currently blocked by your browser for this site. Click the tune/lock icon beside the address bar, set{' '}
              <strong className="font-semibold">Notifications</strong> to <strong className="font-semibold">Allow</strong>, and return here.
            </div>
          )}

          <div className="divide-y divide-[var(--border-hairline)]">
            {(
              [
                {
                  key: 'inApp',
                  title: 'In-app message alerts',
                  desc: 'Show toast notifications when messages arrive in background chats.',
                },
                {
                  key: 'sound',
                  title: 'Call ringtone & message sounds',
                  desc: 'Play incoming call ringtone and message chime even from background tabs.',
                },
                {
                  key: 'preview',
                  title: 'Show message preview',
                  desc: 'Include message text inside alert notifications.',
                },
                {
                  key: 'browser',
                  title: 'Desktop / browser notifications',
                  desc:
                    notifEnvStatus === 'granted'
                      ? 'Active — calls and messages will pop up when you work in another tab.'
                      : notifEnvStatus === 'iframe-restricted'
                        ? 'Saved for full browser tabs (embedded previews restrict OS popups).'
                        : notifEnvStatus === 'denied'
                          ? 'Blocked in browser site settings — allow notifications in your address bar.'
                          : 'Pop up call and message alerts when you are working in another tab.',
                },
              ] as const
            ).map((item) => {
              const enabled = settings.notificationPreferences[item.key];
              return (
                <div key={item.key} className="flex items-center justify-between gap-4 py-3 first:pt-0 last:pb-0">
                  <div>
                    <p className="text-sm font-medium text-[var(--text-primary)]">{item.title}</p>
                    <p className="text-xs text-[var(--text-muted)]">{item.desc}</p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={enabled}
                    aria-label={item.title}
                    onClick={() => {
                      if (item.key === 'browser' && !enabled) {
                        void handleRequestBrowserNotifications();
                        return;
                      }
                      void patchSettings({
                        notificationPreferences: {
                          ...settings.notificationPreferences,
                          [item.key]: !enabled,
                        },
                      });
                    }}
                    className={`relative w-11 h-6 rounded-full transition-colors shrink-0 ${
                      enabled ? 'bg-[var(--accent-primary)]' : 'bg-slate-300 dark:bg-slate-700'
                    }`}
                  >
                    <span
                      className={`block w-5 h-5 rounded-full bg-white shadow-xs transition-transform ${
                        enabled ? 'translate-x-5.5' : 'translate-x-0.5'
                      }`}
                    />
                  </button>
                </div>
              );
            })}
          </div>
        </section>

        {/* Share / Publish App Link */}
        <section className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-5 sm:p-6 space-y-3">
          {hostEnv === 'dev-preview' ? (
            <>
              <div>
                <h2 className="font-display text-base font-semibold text-[var(--text-primary)]">
                  Publish for Public Access
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-[var(--text-secondary)]">
                  You are currently viewing a private development preview. Other people cannot open this preview URL directly.
                </p>
              </div>
              <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-workspace)] p-3.5 space-y-2 text-xs text-[var(--text-secondary)] leading-relaxed">
                <p>
                  <strong className="font-semibold text-[var(--text-primary)]">Option 1 (Quickest):</strong>{' '}
                  Use the <strong className="font-semibold text-[var(--text-primary)]">Share</strong> or{' '}
                  <strong className="font-semibold text-[var(--text-primary)]">Deploy</strong> button in the top-right toolbar of AI Studio to publish your live link.
                </p>
                <p>
                  <strong className="font-semibold text-[var(--text-primary)]">Option 2 (Free custom-style domain):</strong>{' '}
                  Push this project to GitHub, import it on{' '}
                  <strong className="font-semibold text-[var(--text-primary)]">Vercel</strong> (free tier) to get a permanent{' '}
                  <span className="font-mono text-[var(--text-primary)]">your-app.vercel.app</span> link, then add that domain under{' '}
                  <strong className="font-semibold text-[var(--text-primary)]">Firebase Console → Authentication → Settings → Authorized domains</strong>.
                </p>
              </div>
            </>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-display text-base font-semibold text-[var(--text-primary)]">
                    Public Web Link
                  </h2>
                  <p className="mt-1 text-xs text-[var(--text-secondary)]">
                    Share this link so anyone can open Kestrel in a full browser tab on mobile or desktop.
                  </p>
                </div>
                <a
                  href={appOrigin || '/'}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-white text-xs font-semibold shrink-0 transition-colors"
                >
                  <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                  Open in full tab
                </a>
              </div>
              <div className="flex items-center gap-2 pt-1">
                <input
                  type="text"
                  readOnly
                  value={appOrigin}
                  aria-label="Public app URL"
                  className="w-full h-9 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-workspace)] px-3 text-xs font-mono text-[var(--text-primary)] select-all"
                />
                <button
                  type="button"
                  onClick={() => {
                    if (typeof navigator !== 'undefined' && navigator.clipboard && appOrigin) {
                      navigator.clipboard.writeText(appOrigin).catch(() => {});
                      onNotify('App link copied to clipboard!', 'success');
                    }
                  }}
                  className="h-9 px-3.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-workspace)] hover:bg-[var(--bg-surface)] text-xs font-semibold text-[var(--text-primary)] whitespace-nowrap shrink-0"
                >
                  Copy Link
                </button>
              </div>
            </>
          )}
        </section>

        {/* Security & Architecture Guarantees */}
        <section className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-5 sm:p-6 space-y-2">
          <div className="flex items-center gap-2 text-sm font-semibold text-[var(--text-primary)]">
            <ShieldCheck className="w-4 h-4 text-[var(--accent-primary)]" aria-hidden="true" />
            <span>Security &amp; Transport Guarantees</span>
          </div>
          <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
            Accounts are authenticated via Firebase Authentication (Email/Password with email verification or Google Sign-In). Conversations, messages, reactions, and call signaling sync in real time over Cloud Firestore with security rules enforcing conversation membership, schema validation, and PII isolation.
          </p>
          <p className="text-[11px] text-[var(--text-muted)]">
            WebRTC calling uses multi-provider STUN ICE negotiation with automatic TURN relay fallback for strict mobile and firewall networks.
          </p>
        </section>
      </div>
    </div>
  );
}
