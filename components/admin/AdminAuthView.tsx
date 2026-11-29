'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { motion } from 'motion/react';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  LogOut,
  Mail,
  MailCheck,
  Moon,
  RefreshCw,
  Shield,
  ShieldAlert,
  Sun,
} from 'lucide-react';
import { KestrelLogo } from '@/components/brand/KestrelLogo';
import { useTheme } from '@/components/providers/ThemeProvider';
import {
  formatFirebaseAuthError,
  useFirebaseAuth,
} from '@/components/providers/FirebaseProvider';
import { isAuthorizedAdminEmail } from '@/lib/admin/analytics';
import { getFirebaseErrorCode } from '@/lib/firebase/auth-helpers';

export function AdminAuthView() {
  const { resolvedTheme, toggleTheme } = useTheme();
  const {
    firebaseUser,
    signInWithEmail,
    signInWithGoogle,
    resendVerificationEmail,
    checkEmailVerification,
    signOut,
    signingOut,
  } = useFirebaseAuth();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [googlePending, setGooglePending] = useState(false);
  const [checkingVerification, setCheckingVerification] = useState(false);
  const [resending, setResending] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(0);

  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const isSignedInAsAuthorizedUnverified = Boolean(
    firebaseUser &&
      isAuthorizedAdminEmail(firebaseUser.email) &&
      !firebaseUser.emailVerified
  );

  const isSignedInAsUnauthorizedAccount = Boolean(
    firebaseUser && !isAuthorizedAdminEmail(firebaseUser.email)
  );

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = setTimeout(() => setResendCooldown((prev) => Math.max(0, prev - 1)), 1000);
    return () => clearTimeout(timer);
  }, [resendCooldown]);

  useEffect(() => {
    if (!isSignedInAsAuthorizedUnverified) return;
    const timer = setInterval(() => {
      void checkEmailVerification().catch(() => undefined);
    }, 4000);
    return () => clearInterval(timer);
  }, [isSignedInAsAuthorizedUnverified, checkEmailVerification]);

  const handleGoogleSignIn = async () => {
    setError(null);
    setNotice(null);
    const authPromise = signInWithGoogle();
    setGooglePending(true);
    try {
      const profile = await authPromise;
      const activeEmail = profile?.email ?? firebaseUser?.email ?? '';
      if (activeEmail && !isAuthorizedAdminEmail(activeEmail)) {
        await signOut();
        setError('Access denied. This account does not have administrator permission.');
      }
    } catch (err) {
      setError(formatFirebaseAuthError(err, 'Google sign-in could not be completed.'));
    } finally {
      setGooglePending(false);
    }
  };

  const handleEmailSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);

    const normalized = email.trim().toLowerCase();
    if (!normalized || !password) {
      setError('Enter both email and password.');
      return;
    }

    if (!isAuthorizedAdminEmail(normalized)) {
      setError('Access denied. This account does not have administrator permission.');
      return;
    }

    setSubmitting(true);
    try {
      const result = await signInWithEmail(normalized, password);
      if (result.needsVerification) {
        setNotice(
          'Verify your email inbox to unlock the console, or click "Continue with Google" to verify instantly.'
        );
      }
    } catch (err) {
      const code = getFirebaseErrorCode(err);
      if (
        code === 'auth/invalid-credential' ||
        code === 'auth/user-not-found' ||
        code === 'auth/wrong-password'
      ) {
        setError('Invalid email or password. You can also sign in directly with Google above.');
      } else {
        setError(formatFirebaseAuthError(err, 'Could not sign in to the Admin Console.'));
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleResendVerification = async () => {
    if (resendCooldown > 0) return;
    setError(null);
    setNotice(null);
    setResending(true);
    try {
      await resendVerificationEmail();
      setNotice('Verification email sent. Check your inbox and spam folder.');
      setResendCooldown(45);
    } catch (err) {
      setError(formatFirebaseAuthError(err, 'Could not resend verification email.'));
    } finally {
      setResending(false);
    }
  };

  const handleCheckVerification = async () => {
    setError(null);
    setCheckingVerification(true);
    try {
      const verified = await checkEmailVerification();
      if (!verified) {
        setNotice('Email not verified yet. Open the link in your inbox, then check again.');
      }
    } catch (err) {
      setError(formatFirebaseAuthError(err, 'Could not refresh verification status.'));
    } finally {
      setCheckingVerification(false);
    }
  };

  return (
    <div className="min-h-dvh w-full bg-[var(--bg-canvas)] text-[var(--text-primary)] flex flex-col">
      {/* Top Minimal Header */}
      <header className="w-full h-16 px-4 sm:px-8 border-b border-[var(--border-hairline)] bg-[var(--bg-workspace)] flex items-center justify-between gap-4 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <KestrelLogo size={28} showWordmark />
          <span className="text-[var(--border-hairline)] select-none">/</span>
          <span className="text-xs sm:text-sm font-medium text-[var(--text-secondary)] truncate">
            Admin Console
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={toggleTheme}
            aria-label={`Switch to ${resolvedTheme === 'dark' ? 'light' : 'dark'} mode`}
            className="h-9 w-9 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] flex items-center justify-center transition-colors"
          >
            {resolvedTheme === 'dark' ? (
              <Sun className="w-4 h-4" aria-hidden="true" />
            ) : (
              <Moon className="w-4 h-4" aria-hidden="true" />
            )}
          </button>

          <Link
            href="/"
            className="h-9 px-3 sm:px-3.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-surface)] text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
            <span>
              Back<span className="hidden sm:inline"> to Kestrel</span>
            </span>
          </Link>
        </div>
      </header>

      {/* Main Split Auth Layout */}
      <main className="flex-1 grid grid-cols-1 lg:grid-cols-[1.05fr_1fr]">
        {/* Left Architectural Security Context Panel */}
        <section className="hidden lg:flex flex-col justify-between p-12 xl:p-16 border-r border-[var(--border-hairline)] bg-[var(--bg-workspace)] relative overflow-hidden">
          <div className="max-w-md space-y-6">
            <div className="w-11 h-11 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--accent-primary)] flex items-center justify-center">
              <Shield className="w-5 h-5" aria-hidden="true" />
            </div>

            <div className="space-y-3">
              <p className="text-xs font-medium tracking-wider uppercase text-[var(--accent-primary)]">
                Restricted Operations Gateway
              </p>
              <h1 className="font-display text-3xl xl:text-4xl font-bold tracking-tight text-[var(--text-primary)] leading-[1.15]">
                Platform oversight for Kestrel messaging.
              </h1>
              <p className="text-sm text-[var(--text-secondary)] leading-relaxed">
                Monitor real-time user growth, group activity, message volume, and Firestore storage
                from a single console locked exclusively to the owner account.
              </p>
            </div>
          </div>

          <div className="max-w-md space-y-5 pt-10 border-t border-[var(--border-hairline)]">
            <div className="grid grid-cols-2 gap-6 text-xs">
              <div className="space-y-1">
                <p className="font-semibold text-[var(--text-primary)]">Single Owner Lock</p>
                <p className="text-[var(--text-muted)] leading-relaxed">
                  Only the authorized administrator email can open this console. No other user has
                  access.
                </p>
              </div>
              <div className="space-y-1">
                <p className="font-semibold text-[var(--text-primary)]">Database Enforced</p>
                <p className="text-[var(--text-muted)] leading-relaxed">
                  Every directory read, moderation action, and deletion is verified by Firestore
                  rules.
                </p>
              </div>
            </div>

            <p className="text-xs text-[var(--text-muted)] font-mono-tabular">
              New administrator registration is permanently disabled.
            </p>
          </div>
        </section>

        {/* Right Authentication Surface */}
        <section className="flex items-center justify-center p-6 sm:p-10 lg:p-14">
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
            className="w-full max-w-[420px] rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-workspace)] p-6 sm:p-8"
          >
            {isSignedInAsUnauthorizedAccount ? (
              <div className="space-y-5" data-testid="admin-unauthorized-panel">
                <div className="w-11 h-11 rounded-xl bg-[var(--status-danger)]/10 text-[var(--status-danger)] flex items-center justify-center">
                  <ShieldAlert className="w-5 h-5" aria-hidden="true" />
                </div>

                <div className="space-y-1.5">
                  <h2 className="font-display text-xl font-bold text-[var(--text-primary)]">
                    Administrator access required
                  </h2>
                  <p className="text-sm text-[var(--text-secondary)] leading-relaxed">
                    You are currently signed in as{' '}
                    <span className="font-medium text-[var(--text-primary)]">
                      {firebaseUser?.email}
                    </span>
                    , which does not have permission to open the Kestrel Admin Console.
                  </p>
                </div>

                <div className="pt-2 space-y-2.5">
                  <button
                    type="button"
                    disabled={signingOut}
                    onClick={() => void signOut()}
                    className="w-full h-11 px-4 rounded-xl bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60 whitespace-nowrap"
                  >
                    {signingOut ? (
                      <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                    ) : (
                      <LogOut className="w-4 h-4" aria-hidden="true" />
                    )}
                    <span>Sign out &amp; switch account</span>
                  </button>

                  <Link
                    href="/"
                    className="w-full h-10 px-4 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-surface)] text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] inline-flex items-center justify-center gap-2 transition-colors"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Return to Kestrel Chat</span>
                  </Link>
                </div>
              </div>
            ) : isSignedInAsAuthorizedUnverified ? (
              <div className="space-y-5" data-testid="admin-verify-panel">
                <div className="w-11 h-11 rounded-xl bg-[var(--accent-soft)] text-[var(--accent-primary)] flex items-center justify-center">
                  <MailCheck className="w-5 h-5" aria-hidden="true" />
                </div>

                <div className="space-y-1.5">
                  <h2 className="font-display text-xl font-bold text-[var(--text-primary)]">
                    Verify administrator email
                  </h2>
                  <p className="text-sm text-[var(--text-secondary)] leading-relaxed">
                    Confirm the verification link sent to{' '}
                    <span className="font-medium text-[var(--text-primary)]">
                      {firebaseUser?.email}
                    </span>{' '}
                    or sign in with Google to unlock immediately.
                  </p>
                </div>

                {error && (
                  <div
                    role="alert"
                    className="rounded-xl border border-[var(--status-danger)]/30 bg-[var(--status-danger)]/10 px-3.5 py-2.5 text-xs text-[var(--status-danger)]"
                  >
                    {error}
                  </div>
                )}

                {notice && (
                  <div
                    role="status"
                    className="rounded-xl border border-[var(--accent-primary)]/25 bg-[var(--accent-soft)] px-3.5 py-2.5 text-xs text-[var(--text-primary)]"
                  >
                    {notice}
                  </div>
                )}

                <div className="space-y-2.5">
                  <button
                    type="button"
                    disabled={googlePending}
                    onClick={() => void handleGoogleSignIn()}
                    className="w-full h-11 px-4 rounded-xl bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60 whitespace-nowrap"
                  >
                    {googlePending ? (
                      <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                    ) : (
                      <Shield className="w-4 h-4" aria-hidden="true" />
                    )}
                    <span>Verify instantly with Google</span>
                  </button>

                  <button
                    type="button"
                    disabled={checkingVerification}
                    onClick={() => void handleCheckVerification()}
                    className="w-full h-10 px-4 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-surface)] text-xs font-semibold text-[var(--text-primary)] inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60 whitespace-nowrap"
                  >
                    {checkingVerification ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                    ) : (
                      <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                    )}
                    <span>I verified my email</span>
                  </button>

                  <button
                    type="button"
                    disabled={resending || resendCooldown > 0}
                    onClick={() => void handleResendVerification()}
                    className="w-full h-10 px-4 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-surface)] text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-50 whitespace-nowrap"
                  >
                    {resending ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                    ) : (
                      <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                    )}
                    <span>
                      {resendCooldown > 0
                        ? `Resend link in ${resendCooldown}s`
                        : 'Resend verification email'}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => void signOut()}
                    className="w-full py-2 text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors"
                  >
                    Sign out
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-6" data-testid="admin-login-form">
                <div className="space-y-1.5">
                  <h2 className="font-display text-2xl font-bold tracking-tight text-[var(--text-primary)]">
                    Admin Sign In
                  </h2>
                  <p className="text-xs sm:text-sm text-[var(--text-secondary)]">
                    Sign in with the authorized administrator account to open the dashboard.
                  </p>
                </div>

                {error && (
                  <div
                    role="alert"
                    data-testid="admin-auth-error"
                    className="rounded-xl border border-[var(--status-danger)]/30 bg-[var(--status-danger)]/10 px-3.5 py-2.5 text-xs text-[var(--status-danger)] leading-relaxed"
                  >
                    {error}
                  </div>
                )}

                {notice && (
                  <div
                    role="status"
                    className="rounded-xl border border-[var(--accent-primary)]/25 bg-[var(--accent-soft)] px-3.5 py-2.5 text-xs text-[var(--text-primary)] leading-relaxed"
                  >
                    {notice}
                  </div>
                )}

                <button
                  type="button"
                  disabled={googlePending || submitting}
                  onClick={() => void handleGoogleSignIn()}
                  data-testid="admin-google-signin"
                  className="w-full h-11 px-4 rounded-xl bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-white text-sm font-semibold inline-flex items-center justify-center gap-2.5 transition-colors disabled:opacity-60 whitespace-nowrap"
                >
                  {googlePending ? (
                    <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <Shield className="w-4 h-4" aria-hidden="true" />
                  )}
                  <span>Continue with Google</span>
                </button>

                <div className="relative flex items-center justify-center">
                  <div className="w-full border-t border-[var(--border-hairline)]" />
                  <span className="bg-[var(--bg-workspace)] px-3 text-[11px] text-[var(--text-muted)] whitespace-nowrap">
                    or sign in with email
                  </span>
                  <div className="w-full border-t border-[var(--border-hairline)]" />
                </div>

                <form onSubmit={handleEmailSignIn} className="space-y-4" noValidate>
                  <div className="space-y-1.5">
                    <label
                      htmlFor="admin-email"
                      className="block text-xs font-semibold text-[var(--text-secondary)]"
                    >
                      Email
                    </label>
                    <div className="relative">
                      <Mail
                        className="w-4 h-4 text-[var(--text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                        aria-hidden="true"
                      />
                      <input
                        id="admin-email"
                        name="email"
                        type="email"
                        autoComplete="username"
                        required
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="Enter administrator email"
                        className="w-full h-11 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] pl-10 pr-3.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--accent-primary)]/35 focus:border-[var(--accent-primary)] transition-colors"
                      />
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label
                      htmlFor="admin-password"
                      className="block text-xs font-semibold text-[var(--text-secondary)]"
                    >
                      Password
                    </label>
                    <div className="relative">
                      <Lock
                        className="w-4 h-4 text-[var(--text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                        aria-hidden="true"
                      />
                      <input
                        id="admin-password"
                        name="password"
                        type={showPassword ? 'text' : 'password'}
                        autoComplete="current-password"
                        required
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Enter password"
                        className="w-full h-11 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] pl-10 pr-10 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--accent-primary)]/35 focus:border-[var(--accent-primary)] transition-colors"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((v) => !v)}
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors"
                      >
                        {showPassword ? (
                          <EyeOff className="w-4 h-4" aria-hidden="true" />
                        ) : (
                          <Eye className="w-4 h-4" aria-hidden="true" />
                        )}
                      </button>
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={submitting || googlePending}
                    data-testid="admin-signin-submit"
                    className="w-full h-11 px-4 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-surface)] text-sm font-semibold text-[var(--text-primary)] inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60 whitespace-nowrap"
                  >
                    {submitting ? (
                      <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                    ) : (
                      <>
                        <span>Sign in with Email</span>
                        <ArrowRight className="w-4 h-4" aria-hidden="true" />
                      </>
                    )}
                  </button>
                </form>

                <p className="pt-3 border-t border-[var(--border-hairline)] text-[11px] text-[var(--text-muted)] leading-relaxed">
                  Restricted portal — only the designated administrator account can sign in.
                </p>
              </div>
            )}
          </motion.div>
        </section>
      </main>
    </div>
  );
}
