'use client';

import React, { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Camera, Crop, Loader2, Trash2 } from 'lucide-react';
import { AuthShell } from '@/components/auth/AuthShell';
import { UserAvatar } from '@/components/ui/UserAvatar';
import { AvatarCropperModal } from '@/components/ui/AvatarCropperModal';
import { useFirebaseAuth } from '@/components/providers/FirebaseProvider';
import { normalizeUsernameInput, updateUserProfile } from '@/lib/firebase/messaging';
import { validateAvatarFileInput } from '@/lib/messaging/avatar';
import type { UserProfile } from '@/types/messaging';

export default function OnboardingPage() {
  const router = useRouter();
  const { authReady, bootstrapping, firebaseUser, profile, setProfile } =
    useFirebaseAuth();

  useEffect(() => {
    if (!authReady || bootstrapping) return;
    if (!firebaseUser) {
      router.replace('/auth/signin');
      return;
    }
    if (!firebaseUser.emailVerified) {
      router.replace('/auth/verify-email');
      return;
    }
    if (profile && profile.onboardingCompleted) {
      router.replace('/');
    }
  }, [authReady, bootstrapping, firebaseUser, profile, router]);

  if (
    !authReady ||
    bootstrapping ||
    !firebaseUser ||
    !firebaseUser.emailVerified ||
    !profile ||
    profile.onboardingCompleted
  ) {
    return (
      <AuthShell title="Account setup" subtitle="Loading your profile...">
        <div className="py-8 flex justify-center">
          <Loader2 className="w-6 h-6 animate-spin text-[var(--accent-primary)]" />
        </div>
      </AuthShell>
    );
  }

  return (
    <OnboardingForm
      key={profile.id}
      profile={profile}
      onCompleted={(updated) => {
        setProfile(updated);
        router.replace('/');
      }}
    />
  );
}

function OnboardingForm({
  profile,
  onCompleted,
}: {
  profile: UserProfile;
  onCompleted: (updated: UserProfile) => void;
}) {
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [displayName, setDisplayName] = useState(profile.displayName);
  const [username, setUsername] = useState(profile.username);
  const [bio, setBio] = useState(profile.bio || '');
  const [avatarUrl, setAvatarUrl] = useState<string | null>(profile.avatarUrl);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [cropperOpen, setCropperOpen] = useState(false);
  const [cropperFile, setCropperFile] = useState<File | null>(null);
  const [cropperDataUrl, setCropperDataUrl] = useState<string | null>(null);

  const canReposition = Boolean(avatarUrl && avatarUrl.startsWith('data:image/'));

  const handleAvatarChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const err = validateAvatarFileInput(file);
    if (err) {
      setError(err);
      return;
    }
    setError(null);
    setCropperDataUrl(null);
    setCropperFile(file);
    setCropperOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const updated = await updateUserProfile(profile.id, profile, {
        displayName,
        username: normalizeUsernameInput(username),
        bio,
        avatarUrl,
        onboardingCompleted: true,
      });
      onCompleted(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not complete setup.');
      setSaving(false);
    }
  };

  return (
    <AuthShell
      title="Complete your profile"
      subtitle="Personalize how contacts see you across conversations."
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {error && (
          <div
            role="alert"
            className="rounded-lg border border-[var(--status-danger)]/30 bg-[var(--status-danger)]/10 px-3.5 py-2.5 text-xs font-medium text-[var(--status-danger)]"
          >
            {error}
          </div>
        )}

        <div className="flex items-center gap-4">
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            aria-label="Upload and position profile photo"
            className="relative group rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)] shrink-0"
          >
            <UserAvatar name={displayName || 'User'} avatarUrl={avatarUrl} size="xl" />
            <span className="absolute -bottom-0.5 -right-0.5 w-6 h-6 rounded-full bg-[var(--accent-primary)] text-white flex items-center justify-center ring-2 ring-[var(--bg-elevated)] shadow-xs">
              <Camera className="w-3 h-3" aria-hidden="true" />
            </span>
          </button>
          <div className="space-y-1.5 min-w-0">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif,image/avif"
              onChange={handleAvatarChange}
              className="hidden"
            />
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-2 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-surface)] transition-colors whitespace-nowrap"
              >
                <Camera className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{avatarUrl ? 'Change Photo' : 'Add Photo'}</span>
              </button>
              {canReposition && (
                <button
                  type="button"
                  onClick={() => {
                    setCropperFile(null);
                    setCropperDataUrl(avatarUrl);
                    setCropperOpen(true);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2.5 py-2 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-surface)] transition-colors whitespace-nowrap"
                >
                  <Crop className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Reposition</span>
                </button>
              )}
              {avatarUrl && (
                <button
                  type="button"
                  onClick={() => setAvatarUrl(null)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] px-2.5 py-2 text-xs font-medium text-[var(--status-danger)] hover:bg-[var(--status-danger)]/10 transition-colors whitespace-nowrap"
                >
                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Remove</span>
                </button>
              )}
            </div>
            <p className="text-[11px] text-[var(--text-muted)]">
              Drag, zoom, and frame your photo (JPG, PNG, WebP, GIF up to 8 MB).
            </p>
          </div>
        </div>

        <div>
          <label htmlFor="onboard-name" className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
            Display name
          </label>
          <input
            id="onboard-name"
            type="text"
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            maxLength={60}
            required
            className="w-full h-11 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 text-sm text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--accent-primary)]/40 focus:border-[var(--accent-primary)]"
          />
        </div>

        <div>
          <label htmlFor="onboard-username" className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
            Username
          </label>
          <input
            id="onboard-username"
            type="text"
            value={username}
            onChange={(e) => setUsername(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ''))}
            maxLength={24}
            required
            className="w-full h-11 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 text-sm font-mono-tabular text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--accent-primary)]/40 focus:border-[var(--accent-primary)]"
          />
        </div>

        <div>
          <label htmlFor="onboard-bio" className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
            Bio
          </label>
          <textarea
            id="onboard-bio"
            rows={2}
            value={bio}
            onChange={(e) => setBio(e.target.value)}
            maxLength={240}
            placeholder="Role, city, or status note"
            className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-sm text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--accent-primary)]/40 focus:border-[var(--accent-primary)] resize-none"
          />
        </div>

        <button
          type="submit"
          disabled={saving}
          className="w-full h-11 rounded-lg bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60"
        >
          {saving && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
          <span>{saving ? 'Saving...' : 'Enter Kestrel Workspace'}</span>
        </button>
      </form>

      <AvatarCropperModal
        open={cropperOpen}
        sourceFile={cropperFile}
        sourceDataUrl={cropperDataUrl}
        title="Position Profile Photo"
        onCancel={() => {
          setCropperOpen(false);
          setCropperFile(null);
          setCropperDataUrl(null);
        }}
        onConfirm={(cropped) => {
          setAvatarUrl(cropped);
          setCropperOpen(false);
          setCropperFile(null);
          setCropperDataUrl(null);
        }}
        onPickDifferentFile={(file) => {
          setCropperDataUrl(null);
          setCropperFile(file);
        }}
      />
    </AuthShell>
  );
}
