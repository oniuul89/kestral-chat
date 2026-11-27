export const REDIRECT_FALLBACK_ERROR_CODES = new Set([
  'auth/popup-blocked',
  'auth/operation-not-supported-in-this-environment',
]);

export function getFirebaseErrorCode(err: unknown): string {
  if (err && typeof err === 'object' && 'code' in err) {
    return String((err as { code?: unknown }).code ?? '');
  }
  return '';
}

/**
 * Determines whether a failed Google popup sign-in should automatically fall back
 * to full-page `signInWithRedirect`.
 *
 * Inside an embedded iframe, `accounts.google.com` blocks framing (`X-Frame-Options: DENY`),
 * so redirect fallback is only triggered in top-level browser tabs.
 */
export function shouldFallbackToRedirectAuth(params: {
  errorCode: string;
  isEmbeddedIframe: boolean;
}): boolean {
  if (params.isEmbeddedIframe) return false;
  return REDIRECT_FALLBACK_ERROR_CODES.has(params.errorCode);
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
      return 'An account with this email already exists. Switch to Sign in to continue.';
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
      return 'Google sign-in window was closed before completing. You can try again or use Sign in without popup below.';
    case 'auth/popup-blocked':
      return 'Popups are blocked in this browser window. Allow popups for this site or use Sign in without popup below.';
    case 'auth/unauthorized-domain':
      return 'This domain is not authorized yet in Firebase Console → Authentication → Settings → Authorized domains. Add this domain there and try again.';
    case 'auth/expired-action-code':
    case 'auth/invalid-action-code':
      return 'This verification or reset link has expired or already been used.';
    default:
      return err instanceof Error && err.message ? err.message : fallback;
  }
}
