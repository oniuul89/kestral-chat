'use client';

import React from 'react';
import { Loader2 } from 'lucide-react';
import { useFirebaseAuth } from '@/components/providers/FirebaseProvider';
import { AdminAuthView } from './AdminAuthView';
import { AdminConsole } from './AdminConsole';

export function AdminRouteClient() {
  const { authReady, firebaseUser, isAdmin, signOut, signingOut } = useFirebaseAuth();

  if (!authReady) {
    return (
      <div className="min-h-dvh w-full bg-[var(--bg-canvas)] text-[var(--text-secondary)] flex flex-col items-center justify-center gap-3 text-xs">
        <Loader2 className="w-6 h-6 animate-spin text-[var(--accent-primary)]" />
        <span>Checking administrator session…</span>
      </div>
    );
  }

  if (!firebaseUser || !isAdmin) {
    return <AdminAuthView />;
  }

  return (
    <AdminConsole
      adminUid={firebaseUser.uid}
      adminEmail={firebaseUser.email || ''}
      onSignOut={signOut}
      signingOut={signingOut}
    />
  );
}
