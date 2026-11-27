'use client';

import React, { useEffect } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Loader2, ShieldAlert } from 'lucide-react';
import { useFirebaseAuth } from '@/components/providers/FirebaseProvider';
import { MessagingWorkspace } from '@/components/workspace/MessagingWorkspace';
import { KestrelLogo } from '@/components/brand/KestrelLogo';

import { Suspense } from 'react';

function HomeContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const initialTab = searchParams.get('tab') || undefined;
  const {
    authReady,
    bootstrapping,
    redirectAuthPending,
    signingOut,
    isAdmin,
    firebaseUser,
    profile,
    settings,
    bootstrapError,
    retryBootstrap,
    signOut,
  } = useFirebaseAuth();

  useEffect(() => {
    if (!authReady || bootstrapping || redirectAuthPending) return;
    if (!firebaseUser) {
      router.replace('/auth/signin');
      return;
    }
    if (!firebaseUser.emailVerified) {
      router.replace('/auth/verify-email');
      return;
    }
    if (profile && !profile.onboardingCompleted) {
      router.replace('/onboarding');
    }
  }, [authReady, bootstrapping, redirectAuthPending, firebaseUser, profile, router]);

  if (!authReady || bootstrapping || redirectAuthPending || signingOut) {
    return (
      <div className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)] flex flex-col items-center justify-center gap-4 p-6">
        <KestrelLogo size={42} showWordmark />
        <div className="flex items-center gap-2 text-xs text-[var(--text-secondary)]">
          <Loader2 className="w-4 h-4 animate-spin text-[var(--accent-primary)]" aria-hidden="true" />
          <span>
            {signingOut
              ? 'Signing out…'
              : redirectAuthPending
                ? 'Completing Google sign-in…'
                : 'Connecting to Kestrel…'}
          </span>
        </div>
      </div>
    );
  }

  if (bootstrapError) {
    return (
      <div className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)] flex items-center justify-center p-6">
        <div className="w-full max-w-md rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-workspace)] p-6 space-y-4 text-center">
          <h1 className="font-display text-lg font-bold">Could not load your profile</h1>
          <p className="text-xs text-[var(--status-danger)] break-words">{bootstrapError}</p>
          <div className="flex items-center justify-center gap-2.5">
            <button
              type="button"
              onClick={() => void retryBootstrap()}
              className="h-10 px-4 rounded-xl bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-white text-xs font-semibold transition-colors"
            >
              Try again
            </button>
            <button
              type="button"
              onClick={() => void signOut().then(() => router.replace('/auth/signin'))}
              className="h-10 px-4 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-surface)] text-[var(--text-primary)] text-xs font-semibold transition-colors"
            >
              Return to Sign In
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!firebaseUser || !firebaseUser.emailVerified || !profile || !settings || !profile.onboardingCompleted) {
    return (
      <div className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)] flex flex-col items-center justify-center gap-3 p-6">
        <Loader2 className="w-5 h-5 animate-spin text-[var(--accent-primary)]" aria-hidden="true" />
        <span className="text-xs text-[var(--text-secondary)]">
          {!firebaseUser ? 'Redirecting to sign in…' : 'Opening workspace…'}
        </span>
      </div>
    );
  }

  if (profile.isSuspended && !isAdmin) {
    return (
      <div className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)] flex items-center justify-center p-6">
        <div className="w-full max-w-md rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-workspace)] p-7 space-y-4 text-center">
          <div className="mx-auto w-12 h-12 rounded-2xl bg-[var(--status-danger)]/12 text-[var(--status-danger)] flex items-center justify-center">
            <ShieldAlert className="w-6 h-6" aria-hidden="true" />
          </div>
          <h1 className="font-display text-xl font-bold">Account suspended</h1>
          <p className="text-sm text-[var(--text-secondary)]">
            Your access to Kestrel has been restricted by a platform administrator. Contact support if you believe this was a mistake.
          </p>
          <button
            type="button"
            onClick={() => void signOut().then(() => router.replace('/auth/signin'))}
            className="h-10 px-5 rounded-xl bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-white text-xs font-semibold transition-colors"
          >
            Sign out
          </button>
        </div>
      </div>
    );
  }

  return <MessagingWorkspace initialUser={profile} initialSettings={settings} initialTab={initialTab} />;
}

export default function HomePage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)] flex flex-col items-center justify-center gap-4 p-6">
          <KestrelLogo size={42} showWordmark />
          <div className="flex items-center gap-2 text-xs text-[var(--text-secondary)]">
            <Loader2 className="w-4 h-4 animate-spin text-[var(--accent-primary)]" aria-hidden="true" />
            <span>Loading Kestrel…</span>
          </div>
        </div>
      }
    >
      <HomeContent />
    </Suspense>
  );
}

