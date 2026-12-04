export const REDIRECT_FALLBACK_ERROR_CODES = new Set([
  'auth/popup-blocked',
  'auth/operation-not-supported-in-this-environment',
]);

export const REDIRECT_PENDING_MAX_AGE_MS = 10 * 60 * 1000;

export function getFirebaseErrorCode(err: unknown): string {
  if (err && typeof err === 'object' && 'code' in err) {
    return String((err as { code?: unknown }).code ?? '');
  }
  return '';
}

export function normalizeHost(hostOrDomain: string): string {
  return hostOrDomain
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/\/.*$/, '');
}

/**
 * Returns true when the current browser host matches the configured Firebase authDomain.
 * Only same-origin auth domains are immune to modern browser third-party storage partitioning
 * during `signInWithRedirect`.
 */
export function isSameOriginAuthDomain(params: {
  currentHost: string;
  authDomain: string;
}): boolean {
  const current = normalizeHost(params.currentHost);
  const authHost = normalizeHost(params.authDomain);
  if (!current || !authHost) return false;
  return current === authHost;
}

/**
 * Determines whether a failed Google popup sign-in should automatically fall back
 * to full-page `signInWithRedirect`.
 *
 * - Inside an embedded iframe, `accounts.google.com` blocks framing (`X-Frame-Options: DENY`).
 * - Across different origins (e.g. `*.vercel.app` with `*.firebaseapp.com`), modern browsers
 *   partition third-party storage and silently drop the redirect session upon return, leaving
 *   users stuck on `/auth/signin`. Therefore automatic redirect fallback is only triggered
 *   when `authDomain` is same-origin with the current host.
 */
export function shouldFallbackToRedirectAuth(params: {
  errorCode: string;
  isEmbeddedIframe: boolean;
  currentHost: string;
  authDomain: string;
}): boolean {
  if (params.isEmbeddedIframe) return false;
  if (!REDIRECT_FALLBACK_ERROR_CODES.has(params.errorCode)) return false;
  return isSameOriginAuthDomain({
    currentHost: params.currentHost,
    authDomain: params.authDomain,
  });
}

/**
 * Validates whether a stored sessionStorage redirect-pending flag is active and recent.
 * Supports both numeric epoch timestamps and the legacy `'1'` flag.
 */
export function isPendingRedirectFresh(
  rawFlag: string | null,
  nowMs: number = Date.now(),
  maxAgeMs: number = REDIRECT_PENDING_MAX_AGE_MS
): boolean {
  if (!rawFlag) return false;
  if (rawFlag === '1') return true;
  const parsed = Number(rawFlag);
  if (!Number.isFinite(parsed) || parsed <= 0) return false;
  const age = nowMs - parsed;
  return age >= -60_000 && age <= maxAgeMs;
}

/**
 * Actionable error shown when the browser returns from Google redirect sign-in
 * without an authenticated session (most commonly caused by third-party cookie /
 * storage partitioning between a deployed domain and `*.firebaseapp.com`).
 */
export function getSilentRedirectFailureMessage(params: {
  currentHost: string;
  authDomain: string;
}): string {
  if (isSameOriginAuthDomain(params)) {
    return 'Google sign-in returned without an active session. Please try "Continue with Google" again or sign in with your email and password.';
  }
  return 'Google redirect sign-in returned without a session because your browser blocked third-party sign-in cookies for Firebase Auth. Allow popups for this site and click "Continue with Google" (popup), or sign in with Email & Password above.';
}

export function formatFirebaseAuthError(
  err: unknown,
  fallback = 'Authentication failed.'
): string {
  const code = getFirebaseErrorCode(err);

  switch (code) {
    case 'auth/operation-not-allowed':
      return 'Email/Password sign-in is not yet enabled in Firebase Console (Authentication → Sign-in method → Email/Password). Enable it there or Continue with Google.';
    case 'auth/email-already-in-use':
      return 'This email is already registered (or belonged to a removed account). Sign in with an active account or create a new account using a different email address.';
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Incorrect email or password. Double-check your credentials or reset your password.';
    case 'auth/weak-password':
      return 'Password must be at least 6 characters long.';
    case 'auth/invalid-email':
      return 'Please enter a valid email address.';
    case 'auth/too-many-requests':
      return 'Too many attempts. Please wait a moment before trying again.';
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
      return 'Google sign-in window was closed before completing. Click "Continue with Google" to try again.';
    case 'auth/popup-blocked':
      return 'Your browser blocked the Google sign-in popup for this site. Click the popup-blocked icon in the address bar (or disable Shields/ad-blocker for this site) and try again, or sign in with Email & Password.';
    case 'auth/unauthorized-domain':
      return 'This domain is not authorized yet in Firebase Console → Authentication → Settings → Authorized domains. Add this domain there and try again.';
    case 'auth/expired-action-code':
    case 'auth/invalid-action-code':
      return 'This verification or reset link has expired or already been used.';
    default:
      return err instanceof Error && err.message ? err.message : fallback;
  }
}
