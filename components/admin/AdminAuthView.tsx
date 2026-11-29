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
  KeyRound,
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

type AdminAuthMode = 'signin' | 'setup' | 'forgot';

export function AdminAuthView() {
  const { resolvedTheme, toggleTheme } = useTheme();
  const {
    firebaseUser,
    signInWithEmail,
    signUpWithEmail,
    signInWithGoogle,
    sendPasswordReset,
    resendVerificationEmail,
    checkEmailVerification,
    signOut,
    signingOut,
  } = useFirebaseAuth();

  const [mode, setMode] = useState<AdminAuthMode>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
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

  const switchMode = (next: AdminAuthMode) => {
    setError(null);
    setNotice(null);
    setPassword('');
    setConfirmPassword('');
    setMode(next);
  };

  const handleSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);

    const normalized = email.trim().toLowerCase();
    if (!normalized || !password) {
      setError('Enter both your administrator email and password.');
      return;
    }

    if (!isAuthorizedAdminEmail(normalized)) {
      setError('This email is not authorized to access the Kestrel Admin Console.');
      return;
    }

    setSubmitting(true);
    try {
      const result = await signInWithEmail(normalized, password);
      if (result.needsVerification) {
        setNotice(
          'Your administrator email is not verified yet. Please verify your inbox to unlock the console.'
        );
      }
    } catch (err) {
      const code = getFirebaseErrorCode(err);
      if (
        code === 'auth/invalid-credential' ||
        code === 'auth/user-not-found' ||
        code === 'auth/wrong-password'
      ) {
        setError(
          'Invalid email or password. If you have not registered a password for this admin account yet, choose "First-time password setup" or sign in with Google.'
        );
      } else {
        setError(formatFirebaseAuthError(err, 'Could not sign in to the Admin Console.'));
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleFirstTimeSetup = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);

    const normalized = email.trim().toLowerCase();
    if (!isAuthorizedAdminEmail(normalized)) {
      setError('Only the designated administrator email can initialize console credentials.');
      return;
    }
    if (password.length < 8) {
      setError('Choose a strong password of at least 8 characters.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setSubmitting(true);
    try {
      await signUpWithEmail({
        displayName: 'Kestrel Administrator',
        email: normalized,
        password,
      });
      setNotice(
        'Administrator credentials created. Check your inbox and verify the email link to activate console access.'
      );
    } catch (err) {
      const code = getFirebaseErrorCode(err);
      if (code === 'auth/email-already-in-use') {
        setError(
          'An account already exists for this email. Use "Reset password" to set a new password, or sign in with Google.'
        );
      } else {
        setError(formatFirebaseAuthError(err, 'Could not initialize administrator credentials.'));
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleForgotPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);

    const normalized = email.trim().toLowerCase();
    if (!isAuthorizedAdminEmail(normalized)) {
      setError('Password resets here are restricted to the designated administrator email.');
      return;
    }

    setSubmitting(true);
    try {
      await sendPasswordReset(normalized);
      setNotice(
        'Password reset instructions have been sent to your administrator inbox. After resetting, return here to sign in.'
      );
      setMode('signin');
    } catch (err) {
      setError(formatFirebaseAuthError(err, 'Could not send password reset email.'));
    } finally {
      setSubmitting(false);
    }
  };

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
        setError('That Google account is not authorized for the Kestrel Admin Console.');
      }
    } catch (err) {
      setError(formatFirebaseAuthError(err, 'Google sign-in could not be completed.'));
    } finally {
      setGooglePending(false);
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
        setNotice('Email not verified yet. Open the verification link in your inbox, then check again.');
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
        {/* Left Architectural Identity & Security Context Panel */}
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
                Monitor real-time user growth, group creation, message throughput, and Firestore
                storage footprint from a single isolated console.
              </p>
            </div>
          </div>

          <div className="max-w-md space-y-5 pt-10 border-t border-[var(--border-hairline)]">
            <div className="grid grid-cols-2 gap-6 text-xs">
              <div className="space-y-1">
                <p className="font-semibold text-[var(--text-primary)]">Directory & Removal</p>
                <p className="text-[var(--text-muted)] leading-relaxed">
                  Inspect registered accounts, suspend abusive users, or remove accounts cleanly.
                </p>
              </div>
              <div className="space-y-1">
                <p className="font-semibold text-[var(--text-primary)]">Groups & Storage</p>
                <p className="text-[var(--text-muted)] leading-relaxed">
                  Audit active group spaces, message counts, and attachment storage usage.
                </p>
              </div>
            </div>

            <p className="text-xs text-[var(--text-muted)] font-mono-tabular">
              Protected by verified Firebase Authentication and server-enforced Firestore rules.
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
                    <span>Sign out & switch to Admin login</span>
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
                    Firestore security rules require a verified email before unlocking admin data.
                    Open the verification link sent to{' '}
                    <span className="font-medium text-[var(--text-primary)]">
                      {firebaseUser?.email}
                    </span>
                    .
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
                    disabled={checkingVerification}
                    onClick={() => void handleCheckVerification()}
                    className="w-full h-11 px-4 rounded-xl bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60"
                  >
                    {checkingVerification ? (
                      <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                    ) : (
                      <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                    )}
                    <span>I verified my email</span>
                  </button>

                  <button
                    type="button"
                    disabled={resending || resendCooldown > 0}
                    onClick={() => void handleResendVerification()}
                    className="w-full h-10 px-4 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-surface)] text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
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
                    disabled={googlePending}
                    onClick={() => void handleGoogleSignIn()}
                    className="w-full h-10 px-4 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-workspace)] hover:bg-[var(--bg-surface)] text-xs font-semibold text-[var(--text-primary)] inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60"
                  >
                    {googlePending ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                    ) : (
                      <Shield className="w-3.5 h-3.5 text-[var(--accent-primary)]" aria-hidden="true" />
                    )}
                    <span>Verify instantly with Google Sign-In</span>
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
                    {mode === 'signin'
                      ? 'Admin Sign In'
                      : mode === 'setup'
                        ? 'Initialize Admin Password'
                        : 'Reset Admin Password'}
                  </h2>
                  <p className="text-xs sm:text-sm text-[var(--text-secondary)]">
                    {mode === 'signin'
                      ? 'Authenticate with your verified administrator account to open the dashboard.'
                      : mode === 'setup'
                        ? 'Register a Firebase email and password credential for your administrator account.'
                        : 'Send a password reset link to your authorized administrator email.'}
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

                <form
                  onSubmit={
                    mode === 'signin'
                      ? handleSignIn
                      : mode === 'setup'
                        ? handleFirstTimeSetup
                        : handleForgotPassword
                  }
                  className="space-y-4"
                  noValidate
                >
                  <div className="space-y-1.5">
                    <label
                      htmlFor="admin-email"
                      className="block text-xs font-semibold text-[var(--text-secondary)]"
                    >
                      Administrator Email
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
                        placeholder="admin@domain.com"
                        className="w-full h-11 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] pl-10 pr-3.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--accent-primary)]/35 focus:border-[var(--accent-primary)] transition-colors"
                      />
                    </div>
                  </div>

                  {mode !== 'forgot' && (
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <label
                          htmlFor="admin-password"
                          className="block text-xs font-semibold text-[var(--text-secondary)]"
                        >
                          Password
                        </label>
                        {mode === 'signin' && (
                          <button
                            type="button"
                            onClick={() => switchMode('forgot')}
                            className="text-xs font-medium text-[var(--accent-primary)] hover:underline"
                          >
                            Forgot password?
                          </button>
                        )}
                      </div>
                      <div className="relative">
                        <Lock
                          className="w-4 h-4 text-[var(--text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                          aria-hidden="true"
                        />
                        <input
                          id="admin-password"
                          name="password"
                          type={showPassword ? 'text' : 'password'}
                          autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
                          required
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          placeholder="Enter your password"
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
                  )}

                  {mode === 'setup' && (
                    <div className="space-y-1.5">
                      <label
                        htmlFor="admin-confirm-password"
                        className="block text-xs font-semibold text-[var(--text-secondary)]"
                      >
                        Confirm Password
                      </label>
                      <div className="relative">
                        <KeyRound
                          className="w-4 h-4 text-[var(--text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                          aria-hidden="true"
                        />
                        <input
                          id="admin-confirm-password"
                          name="confirmPassword"
                          type={showPassword ? 'text' : 'password'}
                          autoComplete="new-password"
                          required
                          value={confirmPassword}
                          onChange={(e) => setConfirmPassword(e.target.value)}
                          placeholder="Re-enter your password"
                          className="w-full h-11 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] pl-10 pr-3.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--accent-primary)]/35 focus:border-[var(--accent-primary)] transition-colors"
                        />
                      </div>
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={submitting || googlePending}
                    className="w-full h-11 px-4 rounded-xl bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60 whitespace-nowrap"
                  >
                    {submitting ? (
                      <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                    ) : (
                      <>
                        <span>
                          {mode === 'signin'
                            ? 'Sign in to Console'
                            : mode === 'setup'
                              ? 'Create Admin Credential'
                              : 'Send Reset Link'}
                        </span>
                        <ArrowRight className="w-4 h-4" aria-hidden="true" />
                      </>
                    )}
                  </button>
                </form>

                {mode === 'signin' && (
                  <>
                    <div className="relative flex items-center justify-center">
                      <div className="w-full border-t border-[var(--border-hairline)]" />
                      <span className="bg-[var(--bg-workspace)] px-3 text-[11px] text-[var(--text-muted)] whitespace-nowrap">
                        or continue with
                      </span>
                      <div className="w-full border-t border-[var(--border-hairline)]" />
                    </div>

                    <button
                      type="button"
                      disabled={googlePending || submitting}
                      onClick={() => void handleGoogleSignIn()}
                      className="w-full h-11 px-4 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-surface)] text-sm font-semibold text-[var(--text-primary)] inline-flex items-center justify-center gap-2.5 transition-colors disabled:opacity-60 whitespace-nowrap"
                    >
                      {googlePending ? (
                        <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                      ) : (
                        <Shield className="w-4 h-4 text-[var(--accent-primary)]" aria-hidden="true" />
                      )}
                      <span>Continue with Google</span>
                    </button>
                  </>
                )}

                <div className="pt-3 border-t border-[var(--border-hairline)] flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-secondary)]">
                  {mode === 'signin' ? (
                    <>
                      <span>First time using password login?</span>
                      <button
                        type="button"
                        onClick={() => switchMode('setup')}
                        className="font-semibold text-[var(--accent-primary)] hover:underline whitespace-nowrap"
                      >
                        First-time password setup
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={() => switchMode('signin')}
                      className="font-semibold text-[var(--accent-primary)] hover:underline inline-flex items-center gap-1.5"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Back to Admin Sign In</span>
                    </button>
                  )}
                </div>
              </div>
            )}
          </motion.div>
        </section>
      </main>
    </div>
  );
}
