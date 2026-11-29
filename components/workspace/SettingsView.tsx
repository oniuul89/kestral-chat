'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowLeft,
  AtSign,
  Bell,
  Camera,
  Check,
  ChevronRight,
  Copy,
  Crop,
  ExternalLink,
  Loader2,
  LogOut,
  Palette,
  RotateCcw,
  Search,
  Shield,
  Trash2,
  Upload,
  User,
  Volume2,
  X,
} from 'lucide-react';
import { UserAvatar } from '@/components/ui/UserAvatar';
import { AvatarCropperModal } from '@/components/ui/AvatarCropperModal';
import { PWAInstallButton } from '@/components/pwa/PWAInstallButton';
import { useTheme } from '@/components/providers/ThemeProvider';
import { SettingsAppearancePanel } from '@/components/workspace/settings/SettingsAppearancePanel';
import {
  BLUEPRINT_LIMITS,
  normalizeUsernameInput,
  updateUserProfile,
  updateUserSettings,
} from '@/lib/firebase/messaging';
import { validateAvatarFileInput } from '@/lib/messaging/avatar';
import {
  getNotificationEnvStatus,
  playMentionAlertSound,
  playMessageAlertSound,
  showDesktopNotification,
  unlockAlertAudio,
  type NotificationEnvStatus,
} from '@/lib/messaging/alerts';
import {
  filterSettingsSections,
  SETTINGS_SECTIONS,
  type SettingsSectionId,
} from '@/lib/messaging/preferences';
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

const SECTION_ICONS: Record<
  SettingsSectionId,
  React.ComponentType<{ className?: string }>
> = {
  profile: User,
  appearance: Palette,
  privacy: Shield,
  notifications: Bell,
  account: LogOut,
};

export function SettingsView({
  user,
  settings,
  onUserUpdated,
  onSettingsUpdated,
  onSignOut,
  signingOut = false,
  onNotify,
}: SettingsViewProps) {
  const { setTheme, prefs, updatePrefs, resetPrefs } = useTheme();
  const avatarInputRef = useRef<HTMLInputElement>(null);

  const [activeSection, setActiveSection] = useState<SettingsSectionId>('profile');
  const [mobileDetailOpen, setMobileDetailOpen] = useState(false);
  const [sectionSearch, setSectionSearch] = useState('');

  // Profile form state
  const [displayName, setDisplayName] = useState(user.displayName);
  const [username, setUsername] = useState(user.username);
  const [bio, setBio] = useState(user.bio);
  const [avatarUrl, setAvatarUrl] = useState<string | null>(user.avatarUrl);
  const [savingProfile, setSavingProfile] = useState(false);
  const [savingAvatar, setSavingAvatar] = useState(false);
  const [dragOverAvatar, setDragOverAvatar] = useState(false);

  // Interactive Avatar Cropper / Positioner modal state
  const [cropperOpen, setCropperOpen] = useState(false);
  const [cropperFile, setCropperFile] = useState<File | null>(null);
  const [cropperDataUrl, setCropperDataUrl] = useState<string | null>(null);

  const [notifEnvStatus, setNotifEnvStatus] = useState<NotificationEnvStatus>(() =>
    getNotificationEnvStatus()
  );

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

  const visibleSections = useMemo(
    () => filterSettingsSections(sectionSearch),
    [sectionSearch]
  );

  const activeSectionMeta = useMemo(
    () => SETTINGS_SECTIONS.find((s) => s.id === activeSection) ?? SETTINGS_SECTIONS[0],
    [activeSection]
  );

  const cleanedUsername = useMemo(() => normalizeUsernameInput(username), [username]);
  const displayNameTrimmed = displayName.trim();
  const isNameValid =
    displayNameTrimmed.length >= 2 &&
    displayNameTrimmed.length <= BLUEPRINT_LIMITS.DISPLAY_NAME_MAX;
  const isUsernameValid = BLUEPRINT_LIMITS.USERNAME_REGEX.test(cleanedUsername);

  const hasProfileChanges =
    displayNameTrimmed !== user.displayName.trim() ||
    cleanedUsername !== user.username ||
    bio.trim() !== (user.bio || '').trim();

  const canRepositionCurrentPhoto = Boolean(avatarUrl && avatarUrl.startsWith('data:image/'));

  const handleSelectSection = (id: SettingsSectionId) => {
    setActiveSection(id);
    setMobileDetailOpen(true);
  };

  const openCropperForFile = (file: File) => {
    const err = validateAvatarFileInput(file);
    if (err) {
      onNotify(err, 'error');
      return;
    }
    setCropperDataUrl(null);
    setCropperFile(file);
    setCropperOpen(true);
  };

  const handleAvatarInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    openCropperForFile(file);
  };

  const handleAvatarDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragOverAvatar(false);
    const file = e.dataTransfer.files?.[0];
    if (!file) return;
    openCropperForFile(file);
  };

  const handleOpenRepositionExisting = () => {
    if (!canRepositionCurrentPhoto || !avatarUrl) return;
    setCropperFile(null);
    setCropperDataUrl(avatarUrl);
    setCropperOpen(true);
  };

  const handleConfirmCroppedAvatar = async (croppedDataUrl: string) => {
    setSavingAvatar(true);
    try {
      const updated = await updateUserProfile(user.id, user, {
        displayName: isNameValid ? displayNameTrimmed : user.displayName,
        username: isUsernameValid ? cleanedUsername : user.username,
        bio,
        avatarUrl: croppedDataUrl,
      });
      setAvatarUrl(updated.avatarUrl);
      onUserUpdated(updated);
      setCropperOpen(false);
      setCropperFile(null);
      setCropperDataUrl(null);
      onNotify('Profile photo updated', 'success');
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Could not save profile photo',
        'error'
      );
    } finally {
      setSavingAvatar(false);
    }
  };

  const handleRemoveAvatar = async () => {
    if (!avatarUrl || savingAvatar) return;
    setSavingAvatar(true);
    try {
      const updated = await updateUserProfile(user.id, user, {
        displayName: isNameValid ? displayNameTrimmed : user.displayName,
        username: isUsernameValid ? cleanedUsername : user.username,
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
      setSavingAvatar(false);
    }
  };

  const handleResetProfileForm = () => {
    setDisplayName(user.displayName);
    setUsername(user.username);
    setBio(user.bio);
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isNameValid) {
      onNotify('Display name must be at least 2 characters.', 'error');
      return;
    }
    if (!isUsernameValid) {
      onNotify('Username must be 3–24 lowercase letters, numbers, or underscores.', 'error');
      return;
    }
    setSavingProfile(true);
    try {
      const updated = await updateUserProfile(user.id, user, {
        displayName: displayNameTrimmed,
        username: cleanedUsername,
        bio,
        avatarUrl,
      });
      setDisplayName(updated.displayName);
      setUsername(updated.username);
      setBio(updated.bio);
      onUserUpdated(updated);
      onNotify('Profile saved', 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not update profile', 'error');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleCopyUsername = () => {
    const handle = `@${user.username}`;
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      navigator.clipboard.writeText(handle).catch(() => undefined);
      onNotify(`Copied ${handle}`, 'success');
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
      onNotify(
        'Could not request notification permission here — open Kestrel in a full tab.',
        'info'
      );
    }
  };

  const handlePreviewMessageChime = () => {
    unlockAlertAudio();
    playMessageAlertSound();
    onNotify('Played message chime', 'info');
  };

  const handlePreviewMentionChime = () => {
    unlockAlertAudio();
    playMentionAlertSound();
    onNotify('Played group @mention chime', 'info');
  };

  const handleTestDesktopAlert = () => {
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
      onNotify('Test desktop notification sent', 'success');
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
    <div className="flex-1 flex min-w-0 min-h-0 h-full bg-[var(--bg-workspace)]">
      {/* Settings Sub Sidebar */}
      <aside
        aria-label="Settings Navigation"
        className={`${
          mobileDetailOpen ? 'hidden md:flex' : 'flex'
        } flex-col w-full md:w-[264px] lg:w-[288px] shrink-0 border-r border-[var(--border-hairline)] bg-[var(--bg-canvas)] min-h-0`}
      >
        {/* Sub-sidebar header */}
        <div className="px-4 pt-5 pb-3 border-b border-[var(--border-hairline)] space-y-3">
          <div>
            <h1 className="font-display text-lg font-bold text-[var(--text-primary)] tracking-tight">
              Settings
            </h1>
            <p className="text-xs text-[var(--text-muted)] mt-0.5">
              Identity, workspace look, and controls
            </p>
          </div>

          {/* Search settings filter */}
          <div className="relative">
            <Search
              className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              value={sectionSearch}
              onChange={(e) => setSectionSearch(e.target.value)}
              placeholder="Find a setting…"
              aria-label="Filter settings sections"
              className="w-full h-9 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-workspace)] pl-8 pr-8 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)]/40 focus:border-[var(--accent-primary)]"
            />
            {sectionSearch && (
              <button
                type="button"
                onClick={() => setSectionSearch('')}
                aria-label="Clear settings filter"
                className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>

        {/* Account quick identity strip */}
        <div className="px-3 pt-3">
          <button
            type="button"
            onClick={() => handleSelectSection('profile')}
            className="w-full flex items-center gap-3 p-2.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-workspace)] hover:bg-[var(--bg-surface)] transition-colors text-left"
          >
            <UserAvatar
              name={displayNameTrimmed || user.displayName}
              avatarUrl={avatarUrl}
              size="md"
              isOnline={settings.privacyPreferences.showOnline}
            />
            <div className="min-w-0 flex-1">
              <p className="text-xs font-semibold text-[var(--text-primary)] truncate">
                {displayNameTrimmed || user.displayName}
              </p>
              <p className="text-[11px] font-mono-tabular text-[var(--text-muted)] truncate">
                @{cleanedUsername || user.username}
              </p>
            </div>
            <ChevronRight
              className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0"
              aria-hidden="true"
            />
          </button>
        </div>

        {/* Sub-sidebar section links */}
        <nav
          aria-label="Settings Categories"
          className="flex-1 overflow-y-auto px-3 py-3 pb-24 md:pb-4 space-y-1"
        >
          {visibleSections.length === 0 ? (
            <div className="px-3 py-6 text-center space-y-2">
              <p className="text-xs text-[var(--text-secondary)]">
                No settings match &ldquo;{sectionSearch}&rdquo;.
              </p>
              <button
                type="button"
                onClick={() => setSectionSearch('')}
                className="text-xs font-semibold text-[var(--accent-primary)] hover:underline"
              >
                Clear search
              </button>
            </div>
          ) : (
            visibleSections.map((section) => {
              const Icon = SECTION_ICONS[section.id];
              const isActive = activeSection === section.id;
              const isDangerItem = section.id === 'account';
              return (
                <button
                  key={section.id}
                  type="button"
                  onClick={() => handleSelectSection(section.id)}
                  aria-current={isActive ? 'page' : undefined}
                  className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)] ${
                    isActive
                      ? 'bg-[var(--accent-soft)] text-[var(--accent-primary)]'
                      : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <span
                    className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 transition-colors ${
                      isActive
                        ? 'bg-[var(--accent-primary)] text-white'
                        : isDangerItem
                          ? 'bg-[var(--bg-workspace)] border border-[var(--border-hairline)] text-[var(--status-danger)]'
                          : 'bg-[var(--bg-workspace)] border border-[var(--border-hairline)] text-[var(--text-secondary)]'
                    }`}
                  >
                    <Icon className="w-4 h-4" aria-hidden="true" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span
                      className={`block text-[13px] leading-tight truncate ${
                        isActive ? 'font-semibold' : 'font-medium text-[var(--text-primary)]'
                      }`}
                    >
                      {section.label}
                    </span>
                    <span className="block text-[11px] text-[var(--text-muted)] truncate mt-0.5">
                      {section.summary}
                    </span>
                  </span>
                  <ChevronRight
                    className={`w-3.5 h-3.5 shrink-0 md:hidden ${
                      isActive ? 'text-[var(--accent-primary)]' : 'text-[var(--text-muted)]'
                    }`}
                    aria-hidden="true"
                  />
                </button>
              );
            })
          )}
        </nav>
      </aside>

      {/* Settings Active Section Pane */}
      <main
        aria-label={activeSectionMeta.label}
        className={`${
          mobileDetailOpen ? 'flex' : 'hidden md:flex'
        } flex-1 flex-col min-w-0 min-h-0 bg-[var(--bg-workspace)]`}
      >
        {/* Contextual Top Breadcrumb Header */}
        <header className="shrink-0 flex items-center justify-between gap-4 px-4 sm:px-8 py-4 border-b border-[var(--border-hairline)] bg-[var(--bg-workspace)]">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileDetailOpen(false)}
              aria-label="Back to Settings menu"
              className="md:hidden w-9 h-9 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] flex items-center justify-center text-[var(--text-primary)] shrink-0"
            >
              <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            </button>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-xs text-[var(--text-muted)]">
                <span>Settings</span>
                <span aria-hidden="true">/</span>
                <span className="text-[var(--text-primary)] font-medium truncate">
                  {activeSectionMeta.label}
                </span>
              </div>
              <h2 className="font-display text-lg sm:text-xl font-bold text-[var(--text-primary)] truncate mt-0.5">
                {activeSectionMeta.label}
              </h2>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <PWAInstallButton />
          </div>
        </header>

        {/* Section Body with smooth compositor-only transition */}
        <div className="flex-1 overflow-y-auto px-4 sm:px-8 py-6 pb-24 md:pb-10">
          <div className="max-w-3xl mx-auto">
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={activeSection}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
              >
                {/* 1. PROFILE */}
                {activeSection === 'profile' && (
                  <div className="space-y-6">
                    <section
                      aria-label="Profile Identity"
                      className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] overflow-hidden"
                    >
                      {/* Drag-and-Drop Photo Zone */}
                      <div
                        onDragOver={(e) => {
                          e.preventDefault();
                          setDragOverAvatar(true);
                        }}
                        onDragLeave={() => setDragOverAvatar(false)}
                        onDrop={handleAvatarDrop}
                        className={`p-5 sm:p-6 border-b border-[var(--border-hairline)] transition-colors ${
                          dragOverAvatar
                            ? 'bg-[var(--accent-soft)]'
                            : 'bg-[var(--bg-workspace)]'
                        }`}
                      >
                        <div className="flex flex-col sm:flex-row sm:items-center gap-5">
                          <div className="flex items-center gap-4 min-w-0 flex-1">
                            <button
                              type="button"
                              onClick={() => avatarInputRef.current?.click()}
                              disabled={savingAvatar}
                              aria-label="Upload and position profile photo"
                              title="Upload and position profile photo"
                              className="relative group rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)] disabled:opacity-60 shrink-0"
                            >
                              <UserAvatar
                                name={displayNameTrimmed || user.displayName}
                                avatarUrl={avatarUrl}
                                size="xl"
                                isOnline={settings.privacyPreferences.showOnline}
                              />
                              <span className="absolute inset-0 rounded-full bg-black/45 text-white opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                                <Camera className="w-5 h-5" aria-hidden="true" />
                              </span>
                              <span className="absolute -bottom-0.5 -right-0.5 w-6 h-6 rounded-full bg-[var(--accent-primary)] text-white flex items-center justify-center ring-2 ring-[var(--bg-workspace)] shadow-xs">
                                {savingAvatar ? (
                                  <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
                                ) : (
                                  <Camera className="w-3 h-3" aria-hidden="true" />
                                )}
                              </span>
                            </button>

                            <div className="min-w-0 space-y-0.5">
                              <p className="font-display text-lg font-bold text-[var(--text-primary)] truncate">
                                {displayNameTrimmed || user.displayName}
                              </p>
                              <p className="text-xs font-mono-tabular text-[var(--text-secondary)] truncate">
                                @{cleanedUsername || user.username} · {user.email}
                              </p>
                              <p className="text-xs text-[var(--text-muted)] line-clamp-2 pt-0.5">
                                {bio.trim() || 'Add a short bio so people know who you are.'}
                              </p>
                            </div>
                          </div>

                          <input
                            ref={avatarInputRef}
                            type="file"
                            accept="image/png,image/jpeg,image/webp,image/gif,image/avif"
                            onChange={handleAvatarInputChange}
                            className="hidden"
                          />

                          <div className="flex flex-wrap items-center gap-2 shrink-0">
                            <button
                              type="button"
                              onClick={() => avatarInputRef.current?.click()}
                              disabled={savingAvatar}
                              className="h-9 px-3.5 rounded-lg bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors disabled:opacity-60 whitespace-nowrap shrink-0"
                            >
                              {savingAvatar ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                              ) : (
                                <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                              )}
                              <span>{avatarUrl ? 'Change photo' : 'Upload photo'}</span>
                            </button>

                            {canRepositionCurrentPhoto && (
                              <button
                                type="button"
                                onClick={handleOpenRepositionExisting}
                                disabled={savingAvatar}
                                className="h-9 px-3 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-surface)] text-xs font-medium text-[var(--text-primary)] inline-flex items-center gap-1.5 transition-colors disabled:opacity-60 whitespace-nowrap shrink-0"
                              >
                                <Crop className="w-3.5 h-3.5" aria-hidden="true" />
                                <span>Reposition</span>
                              </button>
                            )}

                            {avatarUrl && (
                              <button
                                type="button"
                                onClick={() => void handleRemoveAvatar()}
                                disabled={savingAvatar}
                                aria-label="Remove profile photo"
                                className="h-9 px-3 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] hover:bg-[var(--status-danger)]/10 text-xs font-medium text-[var(--status-danger)] inline-flex items-center gap-1.5 transition-colors disabled:opacity-60 whitespace-nowrap shrink-0"
                              >
                                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                                <span>Remove</span>
                              </button>
                            )}
                          </div>
                        </div>

                        <p className="mt-3 text-[11px] text-[var(--text-muted)]">
                          {dragOverAvatar
                            ? 'Drop your photo here to open the position & zoom editor.'
                            : 'Click Change photo or drag & drop an image (JPG, PNG, WebP, GIF up to 8 MB) to crop, zoom, and frame it.'}
                        </p>
                      </div>

                      {/* Editable Profile Form */}
                      <form onSubmit={handleSaveProfile} className="p-5 sm:p-6 space-y-4">
                        <div className="grid sm:grid-cols-2 gap-4">
                          <div className="space-y-1.5">
                            <div className="flex items-center justify-between gap-2">
                              <label
                                htmlFor="settings-name"
                                className="block text-xs font-semibold text-[var(--text-secondary)]"
                              >
                                Display name
                              </label>
                              <span className="text-[11px] font-mono-tabular text-[var(--text-muted)]">
                                {displayName.length}/{BLUEPRINT_LIMITS.DISPLAY_NAME_MAX}
                              </span>
                            </div>
                            <input
                              id="settings-name"
                              type="text"
                              maxLength={BLUEPRINT_LIMITS.DISPLAY_NAME_MAX}
                              value={displayName}
                              onChange={(e) => setDisplayName(e.target.value)}
                              required
                              placeholder="Your full name"
                              className="w-full h-10 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-workspace)] px-3 text-sm text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--accent-primary)]/35 focus:border-[var(--accent-primary)]"
                            />
                            {!isNameValid && (
                              <p className="text-[11px] text-[var(--status-danger)]">
                                Enter at least 2 characters.
                              </p>
                            )}
                          </div>

                          <div className="space-y-1.5">
                            <div className="flex items-center justify-between gap-2">
                              <label
                                htmlFor="settings-username"
                                className="block text-xs font-semibold text-[var(--text-secondary)]"
                              >
                                Username
                              </label>
                              <span className="text-[11px] font-mono-tabular text-[var(--text-muted)]">
                                {cleanedUsername.length}/{BLUEPRINT_LIMITS.USERNAME_MAX}
                              </span>
                            </div>
                            <div className="relative">
                              <span
                                aria-hidden="true"
                                className="absolute left-3 top-1/2 -translate-y-1/2 text-sm font-mono-tabular text-[var(--text-muted)] select-none"
                              >
                                @
                              </span>
                              <input
                                id="settings-username"
                                type="text"
                                maxLength={BLUEPRINT_LIMITS.USERNAME_MAX}
                                value={username}
                                onChange={(e) =>
                                  setUsername(
                                    e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, '')
                                  )
                                }
                                required
                                placeholder="your_handle"
                                className="w-full h-10 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-workspace)] pl-7 pr-3 text-sm font-mono-tabular text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--accent-primary)]/35 focus:border-[var(--accent-primary)]"
                              />
                            </div>
                            {!isUsernameValid && (
                              <p className="text-[11px] text-[var(--status-danger)]">
                                Use 3–24 lowercase letters, numbers, or underscores.
                              </p>
                            )}
                          </div>
                        </div>

                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between gap-2">
                            <label
                              htmlFor="settings-bio"
                              className="block text-xs font-semibold text-[var(--text-secondary)]"
                            >
                              Bio
                            </label>
                            <span className="text-[11px] font-mono-tabular text-[var(--text-muted)]">
                              {bio.length}/{BLUEPRINT_LIMITS.BIO_MAX}
                            </span>
                          </div>
                          <textarea
                            id="settings-bio"
                            rows={3}
                            maxLength={BLUEPRINT_LIMITS.BIO_MAX}
                            value={bio}
                            onChange={(e) => setBio(e.target.value)}
                            placeholder="Write a short note about yourself, role, or status…"
                            className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-workspace)] px-3 py-2 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] resize-none focus:outline-none focus:ring-2 focus:ring-[var(--accent-primary)]/35 focus:border-[var(--accent-primary)]"
                          />
                        </div>

                        <div className="pt-1 flex flex-wrap items-center justify-between gap-3">
                          <span className="text-xs text-[var(--text-muted)]">
                            {hasProfileChanges
                              ? 'You have unsaved profile changes.'
                              : 'Profile syncs across direct chats (custom group nicknames stay separate).'}
                          </span>

                          <div className="flex items-center gap-2 ml-auto">
                            {hasProfileChanges && (
                              <button
                                type="button"
                                disabled={savingProfile}
                                onClick={handleResetProfileForm}
                                className="h-9 px-3 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-workspace)] hover:bg-[var(--bg-surface)] text-xs font-semibold text-[var(--text-secondary)] inline-flex items-center gap-1.5 transition-colors disabled:opacity-50 whitespace-nowrap"
                              >
                                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                                <span>Reset</span>
                              </button>
                            )}

                            <button
                              type="submit"
                              disabled={
                                savingProfile ||
                                !hasProfileChanges ||
                                !isNameValid ||
                                !isUsernameValid
                              }
                              className="h-9 px-4 rounded-lg bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors disabled:opacity-50 whitespace-nowrap"
                            >
                              {savingProfile ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                              ) : (
                                <Check className="w-3.5 h-3.5" aria-hidden="true" />
                              )}
                              <span>{savingProfile ? 'Saving…' : 'Save Profile'}</span>
                            </button>
                          </div>
                        </div>
                      </form>
                    </section>
                  </div>
                )}

                {/* 2. APPEARANCE */}
                {activeSection === 'appearance' && (
                  <SettingsAppearancePanel
                    themePreference={settings.theme}
                    username={user.username}
                    onThemeChange={(next) => void handleThemeChange(next)}
                    onNotify={onNotify}
                  />
                )}

                {/* 3. PRIVACY CONTROLS */}
                {activeSection === 'privacy' && (
                  <div className="space-y-6">
                    <section
                      aria-label="Visibility and Presence"
                      className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] divide-y divide-[var(--border-hairline)] overflow-hidden"
                    >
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
                          <div
                            key={item.key}
                            className="flex items-center justify-between gap-4 px-5 py-4"
                          >
                            <div className="min-w-0">
                              <p className="text-sm font-medium text-[var(--text-primary)]">
                                {item.title}
                              </p>
                              <p className="text-xs text-[var(--text-muted)] mt-0.5">
                                {item.desc}
                              </p>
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
                                enabled
                                  ? 'bg-[var(--accent-primary)]'
                                  : 'bg-slate-300 dark:bg-slate-700'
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

                      {/* Typing indicator broadcast toggle */}
                      <div className="flex items-center justify-between gap-4 px-5 py-4">
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-[var(--text-primary)]">
                            Share typing indicator
                          </p>
                          <p className="text-xs text-[var(--text-muted)] mt-0.5">
                            Let others see when you are actively typing in a conversation.
                          </p>
                        </div>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={prefs.showTypingToOthers}
                          aria-label="Share typing indicator"
                          onClick={() =>
                            updatePrefs({ showTypingToOthers: !prefs.showTypingToOthers })
                          }
                          className={`relative w-11 h-6 rounded-full transition-colors shrink-0 ${
                            prefs.showTypingToOthers
                              ? 'bg-[var(--accent-primary)]'
                              : 'bg-slate-300 dark:bg-slate-700'
                          }`}
                        >
                          <span
                            className={`block w-5 h-5 rounded-full bg-white shadow-xs transition-transform ${
                              prefs.showTypingToOthers ? 'translate-x-5.5' : 'translate-x-0.5'
                            }`}
                          />
                        </button>
                      </div>
                    </section>
                  </div>
                )}

                {/* 4. NOTIFICATIONS */}
                {activeSection === 'notifications' && (
                  <div className="space-y-6">
                    {notifEnvStatus === 'iframe-restricted' && (
                      <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--accent-soft)] px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs text-[var(--text-primary)]">
                        <p className="leading-relaxed">
                          Embedded previews block OS notification permission prompts. Open Kestrel in a full tab to enable desktop popups.
                        </p>
                        <a
                          href={typeof window !== 'undefined' ? window.location.href : '/'}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] px-3 py-1.5 text-xs font-semibold text-white transition-colors whitespace-nowrap shrink-0"
                        >
                          <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Open in Full Tab</span>
                        </a>
                      </div>
                    )}

                    {notifEnvStatus === 'denied' && (
                      <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--status-warning)]/12 px-4 py-3 text-xs text-[var(--text-primary)] leading-relaxed">
                        Desktop notifications are blocked by your browser for this site. Click the site settings icon in the address bar and set{' '}
                        <strong className="font-semibold">Notifications</strong> to{' '}
                        <strong className="font-semibold">Allow</strong>.
                      </div>
                    )}

                    {notifEnvStatus === 'prompt' && (
                      <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                        <p className="text-xs text-[var(--text-secondary)]">
                          Enable native browser notifications to get alerts when Kestrel is in another tab.
                        </p>
                        <button
                          type="button"
                          onClick={() => void handleRequestBrowserNotifications()}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] px-3.5 py-2 text-xs font-semibold text-white transition-colors whitespace-nowrap shrink-0"
                        >
                          <Bell className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Allow Browser Alerts</span>
                        </button>
                      </div>
                    )}

                    {/* Notification Toggles */}
                    <section
                      aria-label="Notification Switches"
                      className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] divide-y divide-[var(--border-hairline)] overflow-hidden"
                    >
                      {(
                        [
                          {
                            key: 'sound',
                            title: 'Call ringtone & message sounds',
                            desc: 'Play incoming call ringtones, regular message chimes, and distinct group @mention alerts.',
                          },
                          {
                            key: 'preview',
                            title: 'Show message preview',
                            desc: 'Include message text inside desktop notifications.',
                          },
                          {
                            key: 'browser',
                            title: 'Desktop / browser notifications',
                            desc:
                              notifEnvStatus === 'granted'
                                ? 'Active — calls and messages pop up when working in another tab.'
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
                          <div
                            key={item.key}
                            className="flex items-center justify-between gap-4 px-5 py-4"
                          >
                            <div className="min-w-0">
                              <p className="text-sm font-medium text-[var(--text-primary)]">
                                {item.title}
                              </p>
                              <p className="text-xs text-[var(--text-muted)] mt-0.5">
                                {item.desc}
                              </p>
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
                                enabled
                                  ? 'bg-[var(--accent-primary)]'
                                  : 'bg-slate-300 dark:bg-slate-700'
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
                    </section>

                    {/* Sound Studio Preview */}
                    <section aria-label="Sound Studio" className="space-y-3">
                      <div>
                        <h3 className="font-display text-sm font-semibold text-[var(--text-primary)]">
                          Sound Preview
                        </h3>
                        <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                          Audition Kestrel&apos;s distinct alert tones and verify audio playback on this device.
                        </p>
                      </div>

                      <div className="grid sm:grid-cols-3 gap-3">
                        <button
                          type="button"
                          onClick={handlePreviewMessageChime}
                          className="flex items-center gap-3 p-3.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-surface)] text-left transition-colors"
                        >
                          <span className="w-9 h-9 rounded-lg bg-[var(--bg-workspace)] border border-[var(--border-hairline)] flex items-center justify-center text-[var(--accent-primary)] shrink-0">
                            <Volume2 className="w-4 h-4" aria-hidden="true" />
                          </span>
                          <span className="min-w-0">
                            <span className="block text-xs font-semibold text-[var(--text-primary)]">
                              Message Chime
                            </span>
                            <span className="block text-[11px] text-[var(--text-muted)]">
                              Standard two-note tone
                            </span>
                          </span>
                        </button>

                        <button
                          type="button"
                          onClick={handlePreviewMentionChime}
                          className="flex items-center gap-3 p-3.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-surface)] text-left transition-colors"
                        >
                          <span className="w-9 h-9 rounded-lg bg-[var(--accent-soft)] flex items-center justify-center text-[var(--accent-primary)] shrink-0">
                            <AtSign className="w-4 h-4" aria-hidden="true" />
                          </span>
                          <span className="min-w-0">
                            <span className="block text-xs font-semibold text-[var(--text-primary)]">
                              Group @Mention
                            </span>
                            <span className="block text-[11px] text-[var(--text-muted)]">
                              Distinct rising chime
                            </span>
                          </span>
                        </button>

                        <button
                          type="button"
                          onClick={handleTestDesktopAlert}
                          className="flex items-center gap-3 p-3.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-surface)] text-left transition-colors"
                        >
                          <span className="w-9 h-9 rounded-lg bg-[var(--bg-workspace)] border border-[var(--border-hairline)] flex items-center justify-center text-[var(--text-primary)] shrink-0">
                            <Bell className="w-4 h-4" aria-hidden="true" />
                          </span>
                          <span className="min-w-0">
                            <span className="block text-xs font-semibold text-[var(--text-primary)]">
                              Test Desktop Alert
                            </span>
                            <span className="block text-[11px] text-[var(--text-muted)]">
                              Send sample OS alert
                            </span>
                          </span>
                        </button>
                      </div>
                    </section>
                  </div>
                )}

                {/* 5. ACCOUNT & SESSION */}
                {activeSection === 'account' && (
                  <div className="space-y-6">
                    {/* Signed-in Identity Overview */}
                    <section
                      aria-label="Account Details"
                      className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] divide-y divide-[var(--border-hairline)] overflow-hidden"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
                        <div className="min-w-0">
                          <p className="text-xs text-[var(--text-muted)]">Signed-in Email</p>
                          <p className="text-sm font-medium text-[var(--text-primary)] font-mono-tabular truncate mt-0.5">
                            {user.email}
                          </p>
                        </div>
                        <span className="text-xs text-[var(--status-online)] font-medium">
                          Verified account
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
                        <div className="min-w-0">
                          <p className="text-xs text-[var(--text-muted)]">Your Handle</p>
                          <p className="text-sm font-medium text-[var(--text-primary)] font-mono-tabular truncate mt-0.5">
                            @{user.username}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={handleCopyUsername}
                          className="h-9 px-3 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-workspace)] hover:bg-[var(--bg-surface)] text-xs font-semibold text-[var(--text-primary)] inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
                        >
                          <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Copy handle</span>
                        </button>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-[var(--text-primary)]">
                            Reset local display &amp; chat preferences
                          </p>
                          <p className="text-xs text-[var(--text-muted)] mt-0.5">
                            Restore default accent color, chat text size, density, and Enter key behavior on this device.
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            resetPrefs();
                            onNotify('Local workspace preferences reset', 'info');
                          }}
                          className="h-9 px-3 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-workspace)] hover:bg-[var(--bg-surface)] text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
                        >
                          <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Reset defaults</span>
                        </button>
                      </div>
                    </section>

                    {/* Sign Out Section */}
                    <section
                      aria-label="Sign Out"
                      className="rounded-xl border border-[var(--status-danger)]/25 bg-[var(--bg-canvas)] p-5 sm:p-6"
                    >
                      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                        <div className="min-w-0 space-y-1">
                          <h3 className="font-display text-base font-semibold text-[var(--text-primary)]">
                            Sign Out
                          </h3>
                          <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                            Sign out of{' '}
                            <span className="font-semibold text-[var(--text-primary)]">
                              {user.displayName}
                            </span>{' '}
                            on this browser. Your conversations and profile stay safely synced when you return.
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={onSignOut}
                          disabled={signingOut}
                          className="inline-flex items-center justify-center gap-2 h-10 px-4 rounded-xl border border-[var(--status-danger)]/35 bg-[var(--status-danger)]/10 hover:bg-[var(--status-danger)] hover:text-white text-xs font-semibold text-[var(--status-danger)] transition-colors disabled:opacity-55 whitespace-nowrap shrink-0"
                        >
                          {signingOut ? (
                            <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                          ) : (
                            <LogOut className="w-4 h-4" aria-hidden="true" />
                          )}
                          <span>{signingOut ? 'Signing out…' : 'Sign out'}</span>
                        </button>
                      </div>
                    </section>
                  </div>
                )}
              </motion.div>
            </AnimatePresence>
          </div>
        </div>
      </main>

      {/* Interactive Profile Photo Cropper & Positioner */}
      <AvatarCropperModal
        open={cropperOpen}
        sourceFile={cropperFile}
        sourceDataUrl={cropperDataUrl}
        title="Position Profile Photo"
        saving={savingAvatar}
        onCancel={() => {
          setCropperOpen(false);
          setCropperFile(null);
          setCropperDataUrl(null);
        }}
        onConfirm={handleConfirmCroppedAvatar}
        onPickDifferentFile={(file) => {
          setCropperDataUrl(null);
          setCropperFile(file);
        }}
      />
    </div>
  );
}
