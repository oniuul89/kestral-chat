import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatFirebaseAuthError,
  getFirebaseErrorCode,
  getSilentRedirectFailureMessage,
  isPendingRedirectFresh,
  isSameOriginAuthDomain,
  normalizeHost,
  shouldFallbackToRedirectAuth,
} from './auth-helpers';

test('normalizeHost and isSameOriginAuthDomain accurately compare hosts', () => {
  assert.equal(normalizeHost('https://Kestrel-Chat.vercel.app/'), 'kestrel-chat.vercel.app');
  assert.equal(
    isSameOriginAuthDomain({
      currentHost: 'kestrel-chat.vercel.app',
      authDomain: 'kestrel-chat.vercel.app',
    }),
    true
  );
  assert.equal(
    isSameOriginAuthDomain({
      currentHost: 'kestrel-chat.vercel.app',
      authDomain: 'project-420518bd-9595-4437-b4d.firebaseapp.com',
    }),
    false
  );
  assert.equal(
    isSameOriginAuthDomain({
      currentHost: '',
      authDomain: 'project-420518bd-9595-4437-b4d.firebaseapp.com',
    }),
    false
  );
});

test('shouldFallbackToRedirectAuth only auto-redirects on same-origin authDomain in top-level tabs', () => {
  assert.equal(
    shouldFallbackToRedirectAuth({
      errorCode: 'auth/popup-blocked',
      isEmbeddedIframe: false,
      currentHost: 'kestrel-chat.vercel.app',
      authDomain: 'kestrel-chat.vercel.app',
    }),
    true
  );

  assert.equal(
    shouldFallbackToRedirectAuth({
      errorCode: 'auth/operation-not-supported-in-this-environment',
      isEmbeddedIframe: false,
      currentHost: 'project-420518bd-9595-4437-b4d.firebaseapp.com',
      authDomain: 'project-420518bd-9595-4437-b4d.firebaseapp.com',
    }),
    true
  );

  // Cross-origin Vercel -> firebaseapp.com must NOT auto-redirect into third-party storage trap
  assert.equal(
    shouldFallbackToRedirectAuth({
      errorCode: 'auth/popup-blocked',
      isEmbeddedIframe: false,
      currentHost: 'kestrel-chat.vercel.app',
      authDomain: 'project-420518bd-9595-4437-b4d.firebaseapp.com',
    }),
    false
  );
});

test('shouldFallbackToRedirectAuth never redirects inside embedded iframes or on non-popup errors', () => {
  assert.equal(
    shouldFallbackToRedirectAuth({
      errorCode: 'auth/popup-blocked',
      isEmbeddedIframe: true,
      currentHost: 'kestrel-chat.vercel.app',
      authDomain: 'kestrel-chat.vercel.app',
    }),
    false
  );

  assert.equal(
    shouldFallbackToRedirectAuth({
      errorCode: 'auth/popup-closed-by-user',
      isEmbeddedIframe: false,
      currentHost: 'kestrel-chat.vercel.app',
      authDomain: 'kestrel-chat.vercel.app',
    }),
    false
  );

  assert.equal(
    shouldFallbackToRedirectAuth({
      errorCode: 'auth/unauthorized-domain',
      isEmbeddedIframe: false,
      currentHost: 'kestrel-chat.vercel.app',
      authDomain: 'kestrel-chat.vercel.app',
    }),
    false
  );
});

test('isPendingRedirectFresh validates timestamps and legacy flags', () => {
  const now = 1_700_000_000_000;
  assert.equal(isPendingRedirectFresh(null, now), false);
  assert.equal(isPendingRedirectFresh('', now), false);
  assert.equal(isPendingRedirectFresh('1', now), true);
  assert.equal(isPendingRedirectFresh(String(now - 30_000), now), true);
  assert.equal(isPendingRedirectFresh(String(now - 11 * 60 * 1000), now), false);
  assert.equal(isPendingRedirectFresh('not-a-timestamp', now), false);
});

test('getSilentRedirectFailureMessage explains cross-origin cookie partitioning clearly', () => {
  const crossOriginMsg = getSilentRedirectFailureMessage({
    currentHost: 'kestrel-chat.vercel.app',
    authDomain: 'project-420518bd-9595-4437-b4d.firebaseapp.com',
  });
  assert.match(crossOriginMsg, /third-party/i);
  assert.match(crossOriginMsg, /popup/i);

  const sameOriginMsg = getSilentRedirectFailureMessage({
    currentHost: 'kestrel-chat.vercel.app',
    authDomain: 'kestrel-chat.vercel.app',
  });
  assert.match(sameOriginMsg, /Continue with Google/i);
});

test('getFirebaseErrorCode and formatFirebaseAuthError extract and format auth errors clearly', () => {
  assert.equal(getFirebaseErrorCode({ code: 'auth/popup-blocked' }), 'auth/popup-blocked');
  assert.equal(getFirebaseErrorCode(new Error('plain')), '');

  const unauthMsg = formatFirebaseAuthError({ code: 'auth/unauthorized-domain' });
  assert.match(unauthMsg, /Authorized domains/i);

  const popupMsg = formatFirebaseAuthError({ code: 'auth/popup-blocked' });
  assert.match(popupMsg, /popup-blocked icon/i);
});
