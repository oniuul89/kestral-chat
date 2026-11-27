import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatFirebaseAuthError,
  getFirebaseErrorCode,
  shouldFallbackToRedirectAuth,
} from './auth-helpers';

test('shouldFallbackToRedirectAuth falls back to redirect on popup-blocked in full browser tabs', () => {
  assert.equal(
    shouldFallbackToRedirectAuth({
      errorCode: 'auth/popup-blocked',
      isEmbeddedIframe: false,
    }),
    true
  );

  assert.equal(
    shouldFallbackToRedirectAuth({
      errorCode: 'auth/operation-not-supported-in-this-environment',
      isEmbeddedIframe: false,
    }),
    true
  );
});

test('shouldFallbackToRedirectAuth does not redirect inside embedded iframes or for non-popup errors', () => {
  assert.equal(
    shouldFallbackToRedirectAuth({
      errorCode: 'auth/popup-blocked',
      isEmbeddedIframe: true,
    }),
    false
  );

  assert.equal(
    shouldFallbackToRedirectAuth({
      errorCode: 'auth/popup-closed-by-user',
      isEmbeddedIframe: false,
    }),
    false
  );

  assert.equal(
    shouldFallbackToRedirectAuth({
      errorCode: 'auth/unauthorized-domain',
      isEmbeddedIframe: false,
    }),
    false
  );
});

test('getFirebaseErrorCode and formatFirebaseAuthError extract and format auth errors clearly', () => {
  assert.equal(getFirebaseErrorCode({ code: 'auth/popup-blocked' }), 'auth/popup-blocked');
  assert.equal(getFirebaseErrorCode(new Error('plain')), '');

  const unauthMsg = formatFirebaseAuthError({ code: 'auth/unauthorized-domain' });
  assert.match(unauthMsg, /Authorized domains/i);

  const popupMsg = formatFirebaseAuthError({ code: 'auth/popup-blocked' });
  assert.match(popupMsg, /without popup/i);
});
