import test from 'node:test';
import assert from 'node:assert/strict';
import {
  extractErrorDescriptor,
  isBrowserExtensionError,
} from './extension-errors';

test('detects chrome-extension requests.js fetch getter error', () => {
  const stack = [
    'TypeError: Cannot set property fetch of #<Window> which has only a getter',
    '    at _._$initInterceptor (chrome-extension://eppiocemhmnlbhjplcgkofciiegomcon/libs/requests.js:1:3574)',
    '    at new _ (chrome-extension://eppiocemhmnlbhjplcgkofciiegomcon/libs/requests.js:1:2864)',
  ].join('\n');

  assert.equal(
    isBrowserExtensionError({
      filename: 'chrome-extension://eppiocemhmnlbhjplcgkofciiegomcon/libs/requests.js',
      message: 'Uncaught TypeError: Cannot set property fetch of #<Window> which has only a getter',
      stack,
      appOrigin: 'http://localhost:3000',
    }),
    true
  );
});

test('detects chrome-extension executors/200.js fetch getter error without filename', () => {
  const stack = [
    'TypeError: Cannot set property fetch of #<Window> which has only a getter',
    '    at chrome-extension://eppiocemhmnlbhjplcgkofciiegomcon/executors/200.js:1:1090',
    '    at chrome-extension://eppiocemhmnlbhjplcgkofciiegomcon/executors/200.js:1:2134',
  ].join('\n');

  assert.equal(
    isBrowserExtensionError({
      filename: '',
      message: 'TypeError: Cannot set property fetch of #<Window> which has only a getter',
      stack,
      appOrigin: 'https://kestral-chat.vercel.app',
    }),
    true
  );
});

test('detects Firefox and Safari web extension protocols', () => {
  assert.equal(
    isBrowserExtensionError({
      filename: 'moz-extension://abc-123/content.js',
      message: 'Script error',
      appOrigin: 'http://localhost:3000',
    }),
    true
  );
  assert.equal(
    isBrowserExtensionError({
      stack: 'at inject (safari-web-extension://def-456/inject.js:10:2)',
      message: 'TypeError: undefined is not an object',
      appOrigin: 'http://localhost:3000',
    }),
    true
  );
});

test('detects bare getter-only Window.fetch mutation when not from app origin', () => {
  assert.equal(
    isBrowserExtensionError({
      message: 'TypeError: Cannot set property fetch of #<Window> which has only a getter',
      appOrigin: 'http://localhost:3000',
    }),
    true
  );
});

test('does not suppress genuine application errors', () => {
  assert.equal(
    isBrowserExtensionError({
      filename: 'http://localhost:3000/_next/static/chunks/app/page.js',
      message: 'TypeError: Cannot read properties of undefined (reading "id")',
      stack: 'TypeError: ...\n    at Page (http://localhost:3000/_next/static/chunks/app/page.js:42:11)',
      appOrigin: 'http://localhost:3000',
    }),
    false
  );

  assert.equal(
    isBrowserExtensionError({
      filename: 'http://localhost:3000/_next/static/chunks/main.js',
      message: 'TypeError: Cannot set property fetch of #<Window> which has only a getter',
      stack: 'at boot (http://localhost:3000/_next/static/chunks/main.js:12:3)',
      appOrigin: 'http://localhost:3000',
    }),
    false
  );
});

test('extractErrorDescriptor normalizes Error objects and strings', () => {
  const err = new TypeError('Cannot set property fetch of #<Window> which has only a getter');
  const fromError = extractErrorDescriptor(err, {
    appOrigin: 'http://localhost:3000',
  });
  assert.equal(fromError.message, err.message);
  assert.ok(fromError.stack && fromError.stack.length > 0);
  assert.equal(isBrowserExtensionError(fromError), true);

  const fromString = extractErrorDescriptor(
    'chrome-extension://eppiocemhmnlbhjplcgkofciiegomcon/libs/requests.js',
    { filename: 'chrome-extension://eppiocemhmnlbhjplcgkofciiegomcon/libs/requests.js' }
  );
  assert.equal(isBrowserExtensionError(fromString), true);
});
