'use client';

import React, { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Camera, Loader2 } from 'lucide-react';
import { AuthShell } from '@/components/auth/AuthShell';
import { UserAvatar } from '@/components/ui/UserAvatar';
import { useFirebaseAuth } from '@/components/providers/FirebaseProvider';
import { normalizeUsernameInput, updateUserProfile } from '@/lib/firebase/messaging';
import type { UserProfile } from '@/types/messaging';

export default function OnboardingPage() {
  const router = useRouter();
  const { authReady, bootstrapping, firebaseUser, profile, setProfile, getIdToken } =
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
      getIdToken={getIdToken}
      onCompleted={(updated) => {
        setProfile(updated);
        router.replace('/');
      }}
    />
  );
}

function OnboardingForm({
  profile,
  getIdToken,
  onCompleted,
}: {
  profile: UserProfile;
  getIdToken: () => Promise<string | null>;
  onCompleted: (updated: UserProfile) => void;
}) {
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [displayName, setDisplayName] = useState(profile.displayName);
  const [username, setUsername] = useState(profile.username);
  const [bio, setBio] = useState(profile.bio || '');
  const [avatarUrl, setAvatarUrl] = useState<string | null>(profile.avatarUrl);
  const [saving, setSaving] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleAvatarChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingAvatar(true);
    setError(null);
    try {
      const token = await getIdToken();
      if (!token) {
        setError('Authentication session expired. Please sign in again.');
        return;
      }
      const fd = new FormData();
      fd.append('file', file);
      const res = await fetch('/api/profile/avatar', {
        method: 'POST',
        headers: { 'X-Firebase-Auth': token },
        body: fd,
      });
      let json: { avatarUrl?: string; error?: string } = {};
      try {
        json = (await res.json()) as { avatarUrl?: string; error?: string };
      } catch {
        // Non-JSON response
      }
      if (!res.ok || !json.avatarUrl) {
        setError(json.error || `Could not upload avatar (${res.status})`);
        return;
      }
      setAvatarUrl(json.avatarUrl);
    } catch {
      setError('Network error uploading avatar.');
    } finally {
      setUploadingAvatar(false);
    }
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
          <UserAvatar name={displayName || 'User'} avatarUrl={avatarUrl} size="xl" />
          <div>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif"
              onChange={handleAvatarChange}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={uploadingAvatar}
              className="inline-flex items-center gap-2 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 py-2 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-surface)] transition-colors"
            >
              {uploadingAvatar ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Camera className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              <span>{uploadingAvatar ? 'Uploading...' : 'Upload Photo'}</span>
            </button>
            <p className="mt-1 text-[11px] text-[var(--text-muted)]">PNG, JPG, or WebP up to 4 MB.</p>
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
            onChange={(e) => setUsername(e.target.value.toLowerCase())}
            maxLength={24}
            required
            className="w-full h-11 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 text-sm text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--accent-primary)]/40 focus:border-[var(--accent-primary)]"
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
    </AuthShell>
  );
}
