'use client';

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { motion } from 'motion/react';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  Mail,
  MailCheck,
  RefreshCw,
  ShieldAlert,
  User,
} from 'lucide-react';
import { AuthShell } from '@/components/auth/AuthShell';
import {
  formatFirebaseAuthError,
  useFirebaseAuth,
} from '@/components/providers/FirebaseProvider';
import { resolvedAuthDomain } from '@/lib/firebase/client';
import { isSameOriginAuthDomain } from '@/lib/firebase/auth-helpers';
import { isAuthorizedAdminEmail } from '@/lib/admin/analytics';
import { isRunningInIframe } from '@/lib/messaging/alerts';

export type AuthMode = 'signin' | 'signup' | 'forgot' | 'verify' | 'reset';

interface AuthExperienceProps {
  initialMode?: AuthMode;
}

export function AuthExperience({ initialMode = 'signin' }: AuthExperienceProps) {
  const router = useRouter();
  const {
    authReady,
    bootstrapping,
    redirectAuthPending,
    firebaseUser,
    profile,
    bootstrapError,
    accountDeletedNotice,
    clearAccountDeletedNotice,
    signInWithGoogle,
    signInWithEmail,
    signUpWithEmail,
    resendVerificationEmail,
    checkEmailVerification,
    applyVerificationCode,
    sendPasswordReset,
    confirmPasswordResetCode,
    retryBootstrap,
    signOut,
  } = useFirebaseAuth();

  const [mode, setMode] = useState<AuthMode>(initialMode);
  const [fullName, setFullName] = useState('');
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
  const [oobCode, setOobCode] = useState<string | null>(null);
  const [showRedirectOption, setShowRedirectOption] = useState(false);

  // Derive active mode without cascading setState effects
  const effectiveMode: AuthMode =
    firebaseUser && !firebaseUser.emailVerified ? 'verify' : mode;

  const isAuthenticatedReady = Boolean(
    authReady && !bootstrapping && firebaseUser?.emailVerified && profile
  );

  // Redirect authenticated, verified users straight to workspace or onboarding
  useEffect(() => {
    if (!isAuthenticatedReady || !profile) return;
    const targetPath = profile.onboardingCompleted ? '/' : '/onboarding';
    router.replace(targetPath);
    const fallbackTimer = window.setTimeout(() => {
      if (window.location.pathname.startsWith('/auth')) {
        window.location.replace(targetPath);
      }
    }, 1500);
    return () => window.clearTimeout(fallbackTimer);
  }, [isAuthenticatedReady, profile, router]);

  // Handle Firebase email action links (?mode=verifyEmail|resetPassword&oobCode=...)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const linkMode = params.get('mode');
    const code = params.get('oobCode');
    if (!code) return;

    let cancelled = false;
    if (linkMode === 'verifyEmail') {
      void (async () => {
        try {
          await applyVerificationCode(code);
          if (!cancelled) {
            setNotice('Your email is verified. You can now sign in to your Kestrel workspace.');
            setMode('signin');
          }
        } catch (err) {
          if (!cancelled) {
            setError(formatFirebaseAuthError(err, 'Could not verify this email link.'));
          }
        }
      })();
    } else if (linkMode === 'resetPassword') {
      queueMicrotask(() => {
        if (!cancelled) {
          setOobCode(code);
          setMode('reset');
        }
      });
    }

    return () => {
      cancelled = true;
    };
  }, [applyVerificationCode]);

  // Poll inbox verification automatically while waiting on the verification screen
  useEffect(() => {
    if (effectiveMode !== 'verify' || !firebaseUser || firebaseUser.emailVerified) return;

    const timer = setInterval(() => {
      void checkEmailVerification().catch(() => undefined);
    }, 4000);

    return () => clearInterval(timer);
  }, [effectiveMode, firebaseUser, checkEmailVerification]);

  // Resend cooldown timer
  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = setTimeout(() => setResendCooldown((prev) => Math.max(0, prev - 1)), 1000);
    return () => clearTimeout(timer);
  }, [resendCooldown]);

  const switchMode = (next: AuthMode) => {
    setError(null);
    setNotice(null);
    if (next === 'signup') {
      clearAccountDeletedNotice();
    }
    setPassword('');
    setConfirmPassword('');
    setMode(next);
  };

  const handleGoogleAuth = async (preferRedirect = false) => {
    // Launch Google auth synchronously before React state updates so the browser
    // preserves the click's user-gesture activation for popup windows.
    const authPromise = signInWithGoogle({ preferRedirect });
    setError(null);
    setNotice(null);
    setGooglePending(true);
    try {
      const userProfile = await authPromise;
      if (userProfile) {
        router.replace(userProfile.onboardingCompleted ? '/' : '/onboarding');
      }
    } catch (err) {
      const canUseSameOriginRedirect =
        !isRunningInIframe() &&
        typeof window !== 'undefined' &&
        isSameOriginAuthDomain({
          currentHost: window.location.host,
          authDomain: resolvedAuthDomain,
        });
      if (canUseSameOriginRedirect) {
        setShowRedirectOption(true);
      }
      setError(formatFirebaseAuthError(err, 'Could not complete Google sign-in.'));
    } finally {
      setGooglePending(false);
    }
  };

  const handleEmailSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setSubmitting(true);
    try {
      const result = await signInWithEmail(email, password);
      if (result.needsVerification) {
        setNotice(
          `Your email (${result.user.email || email}) is not verified yet. Open the verification link sent to your inbox to continue.`
        );
        return;
      }
      if (result.profile) {
        router.replace(result.profile.onboardingCompleted ? '/' : '/onboarding');
      }
    } catch (err) {
      setError(formatFirebaseAuthError(err, 'Could not sign in with this email and password.'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleEmailSignUp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);

    const trimmedName = fullName.trim();
    const trimmedEmail = email.trim();
    if (trimmedName.length < 2) {
      setError('Please enter your full name (at least 2 characters).');
      return;
    }
    if (!trimmedEmail || !trimmedEmail.includes('@')) {
      setError('Please enter a valid Gmail or email address.');
      return;
    }
    if (isAuthorizedAdminEmail(trimmedEmail)) {
      setError('This email address is reserved and cannot be registered here.');
      return;
    }
    if (password.length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }

    setSubmitting(true);
    try {
      await signUpWithEmail({
        displayName: trimmedName,
        email: trimmedEmail,
        password,
      });
      setResendCooldown(60);
      setNotice(`Verification link sent to ${trimmedEmail}. Check your inbox (and Spam folder).`);
    } catch (err) {
      setError(formatFirebaseAuthError(err, 'Could not create your account.'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleCheckVerification = async () => {
    setError(null);
    setNotice(null);
    setCheckingVerification(true);
    try {
      const verified = await checkEmailVerification();
      if (!verified) {
        setError(
          'Email is not verified yet. Open the verification link in your inbox, then click Continue again.'
        );
      }
    } catch (err) {
      setError(formatFirebaseAuthError(err, 'Could not refresh verification status.'));
    } finally {
      setCheckingVerification(false);
    }
  };

  const handleResendVerification = async () => {
    if (resendCooldown > 0) return;
    setError(null);
    setNotice(null);
    setResending(true);
    try {
      await resendVerificationEmail();
      setResendCooldown(60);
      setNotice(
        `Sent a fresh verification email to ${firebaseUser?.email || email || 'your inbox'}.`
      );
    } catch (err) {
      setError(formatFirebaseAuthError(err, 'Could not resend verification email.'));
    } finally {
      setResending(false);
    }
  };

  const handleUseDifferentAccount = async () => {
    setError(null);
    setNotice(null);
    await signOut();
    setMode('signin');
  };

  const handleForgotSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    if (!email.trim() || !email.includes('@')) {
      setError('Enter the email address associated with your account.');
      return;
    }
    setSubmitting(true);
    try {
      await sendPasswordReset(email);
      setNotice(
        `Password reset link sent to ${email.trim()}. Check your inbox to set a new password.`
      );
    } catch (err) {
      setError(formatFirebaseAuthError(err, 'Could not send password reset email.'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleResetPasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    if (!oobCode) {
      setError('Missing password reset link code. Request a fresh link instead.');
      return;
    }
    if (password.length < 6) {
      setError('New password must be at least 6 characters.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    setSubmitting(true);
    try {
      await confirmPasswordResetCode(oobCode, password);
      setNotice('Your password has been updated. Sign in with your new password.');
      setOobCode(null);
      setPassword('');
      setConfirmPassword('');
      setMode('signin');
    } catch (err) {
      setError(formatFirebaseAuthError(err, 'Could not reset password.'));
    } finally {
      setSubmitting(false);
    }
  };

  const activeError = error || bootstrapError;
  const isBusy = submitting || googlePending || bootstrapping || redirectAuthPending || !authReady;
  const pendingEmail = firebaseUser?.email || email.trim();

  const headerCopy =
    effectiveMode === 'signup'
      ? {
          title: 'Create your account',
          subtitle: 'Sign up with any Gmail or email address, or continue with Google below.',
        }
      : effectiveMode === 'verify'
        ? {
            title: 'Verify your email',
            subtitle: 'Confirm the link sent to your inbox to activate your Kestrel workspace.',
          }
        : effectiveMode === 'forgot'
          ? {
              title: 'Reset your password',
              subtitle: 'Enter your email address and we will send you a password reset link.',
            }
          : effectiveMode === 'reset'
            ? {
                title: 'Choose a new password',
                subtitle: 'Set a fresh password to regain access to your account.',
              }
            : {
                title: 'Sign in to Kestrel',
                subtitle: 'Use your email and password, or continue with Google below.',
              };

  if (isAuthenticatedReady) {
    return (
      <AuthShell>
        <div className="py-10 flex flex-col items-center justify-center gap-3 text-center">
          <Loader2 className="w-6 h-6 animate-spin text-[var(--accent-primary)]" aria-hidden="true" />
          <p className="text-sm font-semibold text-[var(--text-primary)]">
            Opening your Kestrel workspace…
          </p>
          <p className="text-xs text-[var(--text-secondary)]">
            Signed in as {firebaseUser?.email}
          </p>
        </div>
      </AuthShell>
    );
  }

  return (
    <AuthShell>
      <div className="space-y-5">
        {/* Segmented Mode Switcher for Login / Create Account */}
        {(effectiveMode === 'signin' || effectiveMode === 'signup') && (
          <div
            role="tablist"
            aria-label="Authentication mode"
            className="grid grid-cols-2 gap-1 p-1 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)]"
          >
            <button
              type="button"
              role="tab"
              aria-selected={effectiveMode === 'signin'}
              data-testid="tab-signin"
              onClick={() => switchMode('signin')}
              className={`h-9 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition-all ${
                effectiveMode === 'signin'
                  ? 'bg-[var(--bg-workspace)] text-[var(--text-primary)] shadow-xs border border-[var(--border-hairline)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              Sign in
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={effectiveMode === 'signup'}
              data-testid="tab-signup"
              onClick={() => switchMode('signup')}
              className={`h-9 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition-all ${
                effectiveMode === 'signup'
                  ? 'bg-[var(--bg-workspace)] text-[var(--text-primary)] shadow-xs border border-[var(--border-hairline)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              Create account
            </button>
          </div>
        )}

        {/* Active Header */}
        <motion.div
          key={effectiveMode}
          initial={{ opacity: 0, y: 4 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.18 }}
        >
          <h1 className="font-display text-2xl font-bold tracking-tight text-[var(--text-primary)]">
            {headerCopy.title}
          </h1>
          <p className="mt-1.5 text-sm text-[var(--text-secondary)] leading-relaxed">
            {headerCopy.subtitle}
          </p>
        </motion.div>

        {/* Alerts */}
        {accountDeletedNotice && (
          <div
            role="alert"
            data-testid="account-deleted-banner"
            className="rounded-xl border border-[var(--status-danger)]/35 bg-[var(--status-danger)]/10 px-4 py-3.5 text-xs text-[var(--status-danger)] leading-relaxed space-y-2.5"
          >
            <div className="flex items-start gap-2.5">
              <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <div className="space-y-1">
                <p className="font-semibold text-[var(--status-danger)]">
                  Account deleted by administrator
                </p>
                <p className="text-[var(--text-secondary)]">{accountDeletedNotice}</p>
              </div>
            </div>
            {effectiveMode !== 'signup' && (
              <div className="flex items-center gap-2 pl-6">
                <button
                  type="button"
                  data-testid="deleted-create-account-button"
                  onClick={() => switchMode('signup')}
                  className="h-8 px-3 rounded-lg bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-white text-xs font-semibold transition-colors whitespace-nowrap"
                >
                  Create a new account
                </button>
              </div>
            )}
          </div>
        )}

        {activeError && (
          <div
            role="alert"
            className="rounded-xl border border-[var(--status-danger)]/30 bg-[var(--status-danger)]/10 px-3.5 py-2.5 text-xs font-medium text-[var(--status-danger)] leading-relaxed space-y-2.5"
          >
            <p>{activeError}</p>
            {firebaseUser?.emailVerified && !profile && !bootstrapping && (
              <div className="flex flex-wrap items-center gap-2 pt-0.5">
                <button
                  type="button"
                  onClick={() => void retryBootstrap()}
                  className="h-8 px-3 rounded-lg bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-white text-xs font-semibold transition-colors"
                >
                  Retry loading workspace
                </button>
                <button
                  type="button"
                  onClick={() => void handleUseDifferentAccount()}
                  className="h-8 px-3 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-primary)] hover:bg-[var(--bg-surface)] text-xs font-semibold transition-colors"
                >
                  Switch account
                </button>
              </div>
            )}
          </div>
        )}

        {notice && (
          <div
            role="status"
            className="rounded-xl border border-[var(--status-online)]/30 bg-[var(--status-online)]/10 px-3.5 py-2.5 text-xs font-medium text-[var(--status-online)] flex items-start gap-2 leading-relaxed"
          >
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{notice}</span>
          </div>
        )}

        {/* SIGN IN FORM */}
        {effectiveMode === 'signin' && (
          <div className="space-y-4">
            <form onSubmit={handleEmailSignIn} className="space-y-3.5">
              <div>
                <label
                  htmlFor="signin-email"
                  className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5"
                >
                  Email address
                </label>
                <div className="relative">
                  <Mail
                    className="w-4 h-4 text-[var(--text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                    aria-hidden="true"
                  />
                  <input
                    id="signin-email"
                    type="email"
                    autoComplete="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@gmail.com"
                    required
                    className="w-full h-11 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] pl-10 pr-3.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--accent-primary)]/35 focus:border-[var(--accent-primary)] transition-colors"
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label
                    htmlFor="signin-password"
                    className="block text-xs font-medium text-[var(--text-secondary)]"
                  >
                    Password
                  </label>
                  <button
                    type="button"
                    onClick={() => switchMode('forgot')}
                    className="text-xs font-medium text-[var(--accent-primary)] hover:underline whitespace-nowrap shrink-0"
                  >
                    Forgot password?
                  </button>
                </div>
                <div className="relative">
                  <Lock
                    className="w-4 h-4 text-[var(--text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                    aria-hidden="true"
                  />
                  <input
                    id="signin-password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter your password"
                    required
                    className="w-full h-11 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] pl-10 pr-10 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--accent-primary)]/35 focus:border-[var(--accent-primary)] transition-colors"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 w-8 h-8 rounded-lg flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)]"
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
                disabled={isBusy}
                data-testid="email-signin-button"
                className="w-full h-11 rounded-xl bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60 whitespace-nowrap shrink-0"
              >
                {submitting ? (
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                ) : (
                  <ArrowRight className="w-4 h-4" aria-hidden="true" />
                )}
                <span>{submitting ? 'Signing in…' : 'Sign in'}</span>
              </button>
            </form>

            <AuthDivider />

            <GoogleContinueButton
              onClick={() => void handleGoogleAuth(false)}
              disabled={isBusy}
              pending={googlePending || redirectAuthPending}
              authReady={authReady}
              bootstrapping={bootstrapping}
              testId="google-signin-button"
            />
            {showRedirectOption && (
              <button
                type="button"
                disabled={isBusy}
                onClick={() => void handleGoogleAuth(true)}
                className="w-full h-10 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] hover:bg-[var(--bg-canvas)] text-xs font-semibold text-[var(--text-primary)] transition-colors disabled:opacity-60"
              >
                Continue with Google (no popup)
              </button>
            )}
          </div>
        )}

        {/* CREATE NEW ACCOUNT FORM */}
        {effectiveMode === 'signup' && (
          <div className="space-y-4">
            <form onSubmit={handleEmailSignUp} className="space-y-3.5">
              <div>
                <label
                  htmlFor="signup-name"
                  className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5"
                >
                  Full name
                </label>
                <div className="relative">
                  <User
                    className="w-4 h-4 text-[var(--text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                    aria-hidden="true"
                  />
                  <input
                    id="signup-name"
                    type="text"
                    autoComplete="name"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Alex Rahman"
                    maxLength={60}
                    required
                    className="w-full h-11 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] pl-10 pr-3.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--accent-primary)]/35 focus:border-[var(--accent-primary)] transition-colors"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="signup-email"
                  className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5"
                >
                  Gmail or email address
                </label>
                <div className="relative">
                  <Mail
                    className="w-4 h-4 text-[var(--text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                    aria-hidden="true"
                  />
                  <input
                    id="signup-email"
                    type="email"
                    autoComplete="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="name@gmail.com"
                    required
                    className="w-full h-11 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] pl-10 pr-3.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--accent-primary)]/35 focus:border-[var(--accent-primary)] transition-colors"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="signup-password"
                  className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5"
                >
                  Password
                </label>
                <div className="relative">
                  <Lock
                    className="w-4 h-4 text-[var(--text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                    aria-hidden="true"
                  />
                  <input
                    id="signup-password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="At least 6 characters"
                    minLength={6}
                    required
                    className="w-full h-11 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] pl-10 pr-10 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--accent-primary)]/35 focus:border-[var(--accent-primary)] transition-colors"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 w-8 h-8 rounded-lg flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                  >
                    {showPassword ? (
                      <EyeOff className="w-4 h-4" aria-hidden="true" />
                    ) : (
                      <Eye className="w-4 h-4" aria-hidden="true" />
                    )}
                  </button>
                </div>
              </div>

              <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)]/70 px-3.5 py-2.5 text-xs text-[var(--text-secondary)] flex items-start gap-2.5 leading-relaxed">
                <MailCheck
                  className="w-4 h-4 text-[var(--accent-primary)] shrink-0 mt-0.5"
                  aria-hidden="true"
                />
                <span>
                  A verification email will be sent to your inbox right away so you can confirm ownership before entering Kestrel.
                </span>
              </div>

              <button
                type="submit"
                disabled={isBusy}
                data-testid="email-signup-button"
                className="w-full h-11 rounded-xl bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60 whitespace-nowrap shrink-0"
              >
                {submitting ? (
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                ) : (
                  <ArrowRight className="w-4 h-4" aria-hidden="true" />
                )}
                <span>{submitting ? 'Creating account…' : 'Create account'}</span>
              </button>
            </form>

            <AuthDivider />

            <GoogleContinueButton
              onClick={() => void handleGoogleAuth(false)}
              disabled={isBusy}
              pending={googlePending || redirectAuthPending}
              authReady={authReady}
              bootstrapping={bootstrapping}
              testId="google-signup-button"
            />
            {showRedirectOption && (
              <button
                type="button"
                disabled={isBusy}
                onClick={() => void handleGoogleAuth(true)}
                className="w-full h-10 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] hover:bg-[var(--bg-canvas)] text-xs font-semibold text-[var(--text-primary)] transition-colors disabled:opacity-60"
              >
                Continue with Google (no popup)
              </button>
            )}
          </div>
        )}

        {/* VERIFY EMAIL SCREEN */}
        {effectiveMode === 'verify' && (
          <div className="space-y-4">
            <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-4 space-y-2">
              <div className="flex items-center gap-2.5 text-xs font-semibold text-[var(--text-primary)]">
                <MailCheck className="w-4 h-4 text-[var(--accent-primary)] shrink-0" aria-hidden="true" />
                <span className="truncate">{pendingEmail || 'Your email inbox'}</span>
              </div>
              <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                Open the verification message from Firebase in your inbox (or Spam folder) and confirm your address. This page checks automatically every few seconds.
              </p>
            </div>

            <button
              type="button"
              onClick={handleCheckVerification}
              disabled={checkingVerification}
              data-testid="verify-continue-button"
              className="w-full h-11 rounded-xl bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60 whitespace-nowrap shrink-0"
            >
              {checkingVerification ? (
                <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
              ) : (
                <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
              )}
              <span>
                {checkingVerification ? 'Checking status…' : "I've verified — Continue"}
              </span>
            </button>

            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={handleResendVerification}
                disabled={resending || resendCooldown > 0}
                className="h-10 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-surface)] text-xs font-semibold text-[var(--text-primary)] inline-flex items-center justify-center gap-1.5 transition-colors disabled:opacity-55 whitespace-nowrap shrink-0"
              >
                {resending ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                )}
                <span>
                  {resendCooldown > 0 ? `Resend (${resendCooldown}s)` : 'Resend email'}
                </span>
              </button>

              <button
                type="button"
                onClick={handleUseDifferentAccount}
                className="h-10 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-surface)] text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
              >
                <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Switch account</span>
              </button>
            </div>
          </div>
        )}

        {/* FORGOT PASSWORD SCREEN */}
        {effectiveMode === 'forgot' && (
          <form onSubmit={handleForgotSubmit} className="space-y-4">
            <div>
              <label
                htmlFor="forgot-email"
                className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5"
              >
                Account email
              </label>
              <div className="relative">
                <Mail
                  className="w-4 h-4 text-[var(--text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  id="forgot-email"
                  type="email"
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@gmail.com"
                  required
                  className="w-full h-11 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] pl-10 pr-3.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--accent-primary)]/35 focus:border-[var(--accent-primary)] transition-colors"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full h-11 rounded-xl bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60 whitespace-nowrap shrink-0"
            >
              {submitting && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
              <span>{submitting ? 'Sending link…' : 'Send reset link'}</span>
            </button>

            <button
              type="button"
              onClick={() => switchMode('signin')}
              className="w-full h-10 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-surface)] text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
            >
              <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Back to sign in</span>
            </button>
          </form>
        )}

        {/* RESET PASSWORD SCREEN */}
        {effectiveMode === 'reset' && (
          <form onSubmit={handleResetPasswordSubmit} className="space-y-4">
            <div>
              <label
                htmlFor="reset-password"
                className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5"
              >
                New password
              </label>
              <input
                id="reset-password"
                type="password"
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                minLength={6}
                required
                className="w-full h-11 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 text-sm text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--accent-primary)]/35 focus:border-[var(--accent-primary)]"
              />
            </div>

            <div>
              <label
                htmlFor="reset-password-confirm"
                className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5"
              >
                Confirm new password
              </label>
              <input
                id="reset-password-confirm"
                type="password"
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                minLength={6}
                required
                className="w-full h-11 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 text-sm text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--accent-primary)]/35 focus:border-[var(--accent-primary)]"
              />
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full h-11 rounded-xl bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60 whitespace-nowrap shrink-0"
            >
              {submitting && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
              <span>{submitting ? 'Updating…' : 'Update password'}</span>
            </button>

            <button
              type="button"
              onClick={() => switchMode('signin')}
              className="w-full h-10 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-surface)] text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
            >
              <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Back to sign in</span>
            </button>
          </form>
        )}
      </div>
    </AuthShell>
  );
}

function AuthDivider() {
  return (
    <div className="relative flex items-center py-0.5" aria-hidden="true">
      <div className="flex-grow border-t border-[var(--border-hairline)]" />
      <span className="px-3 text-[11px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
        or
      </span>
      <div className="flex-grow border-t border-[var(--border-hairline)]" />
    </div>
  );
}

function GoogleContinueButton({
  onClick,
  disabled,
  pending,
  authReady,
  bootstrapping,
  testId,
}: {
  onClick: () => void;
  disabled: boolean;
  pending: boolean;
  authReady: boolean;
  bootstrapping: boolean;
  testId: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      data-testid={testId}
      className="w-full h-11 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-surface)] text-sm font-semibold text-[var(--text-primary)] inline-flex items-center justify-center gap-3 transition-colors disabled:opacity-60 shadow-xs whitespace-nowrap shrink-0"
    >
      {pending || bootstrapping || !authReady ? (
        <Loader2 className="w-4 h-4 animate-spin text-[var(--accent-primary)]" aria-hidden="true" />
      ) : (
        <span
          aria-hidden="true"
          className="w-5 h-5 rounded-full bg-[var(--accent-primary)] text-white text-xs font-bold inline-flex items-center justify-center shrink-0"
        >
          G
        </span>
      )}
      <span>
        {!authReady || bootstrapping
          ? 'Checking session…'
          : pending
            ? 'Connecting Google account…'
            : 'Continue with Google'}
      </span>
    </button>
  );
}
