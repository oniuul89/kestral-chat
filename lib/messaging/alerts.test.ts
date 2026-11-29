import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildTabAlertTitle,
  classifyHostEnvironment,
  classifyNotificationEnvironment,
  DEFAULT_APP_TITLE,
  formatMessageNotificationBody,
  generateBusyToneWavBytes,
  generateMentionChimeWavBytes,
  generateMessageChimeWavBytes,
  generateRingbackWavBytes,
  generateRingtoneWavBytes,
  shouldShowBackgroundNotification,
} from './alerts';

function readAscii(bytes: Uint8Array, offset: number, length: number): string {
  return String.fromCharCode(...bytes.slice(offset, offset + length));
}

function assertValidWav(bytes: Uint8Array, minDurationSamples: number): void {
  assert.ok(bytes.byteLength > 44, 'WAV must be larger than 44-byte header');
  assert.equal(readAscii(bytes, 0, 4), 'RIFF');
  assert.equal(readAscii(bytes, 8, 4), 'WAVE');
  assert.equal(readAscii(bytes, 12, 4), 'fmt ');
  assert.equal(readAscii(bytes, 36, 4), 'data');

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const riffSize = view.getUint32(4, true);
  const dataSize = view.getUint32(40, true);
  assert.equal(riffSize, bytes.byteLength - 8);
  assert.equal(dataSize, bytes.byteLength - 44);
  assert.ok(dataSize / 2 >= minDurationSamples);

  // Confirm audio contains audible non-zero samples
  let peak = 0;
  for (let off = 44; off < bytes.byteLength; off += 2) {
    const sample = Math.abs(view.getInt16(off, true));
    if (sample > peak) peak = sample;
  }
  assert.ok(peak > 1000, `Expected audible WAV peak > 1000, got ${peak}`);
}

test('synthesized ringtone, ringback, busy tone, message chime, and mention chime produce valid audible 16-bit PCM WAV buffers', () => {
  assertValidWav(generateRingtoneWavBytes(), 22050 * 2);
  assertValidWav(generateRingbackWavBytes(), 22050 * 2);
  assertValidWav(generateBusyToneWavBytes(), 22050 * 1.5);
  const regularChime = generateMessageChimeWavBytes();
  const mentionChime = generateMentionChimeWavBytes();
  assertValidWav(regularChime, 22050 * 0.2);
  assertValidWav(mentionChime, 22050 * 0.45);
  assert.notEqual(mentionChime.byteLength, regularChime.byteLength);
});

test('formatMessageNotificationBody handles previews, attachment types, and privacy mode', () => {
  assert.equal(
    formatMessageNotificationBody({ messageType: 'text', body: 'Hello there!', showPreview: true }),
    'Hello there!'
  );
  assert.equal(
    formatMessageNotificationBody({ messageType: 'image', body: '', showPreview: true }),
    'Sent a photo'
  );
  assert.equal(
    formatMessageNotificationBody({ messageType: 'audio', body: '', showPreview: true }),
    'Sent a voice message'
  );
  assert.equal(
    formatMessageNotificationBody({ messageType: 'file', body: '', showPreview: true }),
    'Sent a file attachment'
  );
  assert.equal(
    formatMessageNotificationBody({ messageType: 'text', body: 'Secret text', showPreview: false }),
    'New message on Kestrel'
  );
});

test('shouldShowBackgroundNotification notifies when working in another tab, unfocused window, or different chat', () => {
  // User is in another browser tab (even if same conversation is open)
  assert.equal(
    shouldShowBackgroundNotification({
      isTabVisible: false,
      isWindowFocused: false,
      isActiveConversation: true,
      isMuted: false,
    }),
    true
  );

  // User is in another OS window while tab is visible side-by-side
  assert.equal(
    shouldShowBackgroundNotification({
      isTabVisible: true,
      isWindowFocused: false,
      isActiveConversation: true,
      isMuted: false,
    }),
    true
  );

  // User is actively viewing this exact conversation -> do NOT spam notification
  assert.equal(
    shouldShowBackgroundNotification({
      isTabVisible: true,
      isWindowFocused: true,
      isActiveConversation: true,
      isMuted: false,
    }),
    false
  );

  // Muted conversation -> never notify
  assert.equal(
    shouldShowBackgroundNotification({
      isTabVisible: false,
      isWindowFocused: false,
      isActiveConversation: false,
      isMuted: true,
    }),
    false
  );
});

test('buildTabAlertTitle prioritizes ringing incoming call, then background unread messages', () => {
  assert.equal(
    buildTabAlertTitle({
      incomingCallName: 'Rahim',
      backgroundUnreadCount: 3,
      flashOn: true,
    }),
    'Incoming call from Rahim — Kestrel'
  );
  assert.equal(
    buildTabAlertTitle({
      incomingCallName: 'Rahim',
      flashOn: false,
    }),
    'Incoming call… — Kestrel'
  );
  assert.equal(
    buildTabAlertTitle({
      backgroundUnreadCount: 1,
      latestSenderName: 'Maya',
    }),
    '(1) Maya — Kestrel'
  );
  assert.equal(
    buildTabAlertTitle({
      backgroundUnreadCount: 4,
      latestSenderName: 'Maya',
    }),
    '(4) New messages — Kestrel'
  );
  assert.equal(buildTabAlertTitle({}), DEFAULT_APP_TITLE);
});

test('classifyNotificationEnvironment distinguishes granted, prompt, denied, iframe-restricted, and unsupported', () => {
  assert.equal(
    classifyNotificationEnvironment({
      hasNotificationApi: false,
      permission: 'unsupported',
      isEmbeddedIframe: false,
    }),
    'unsupported'
  );
  assert.equal(
    classifyNotificationEnvironment({
      hasNotificationApi: true,
      permission: 'granted',
      isEmbeddedIframe: true,
    }),
    'granted'
  );
  assert.equal(
    classifyNotificationEnvironment({
      hasNotificationApi: true,
      permission: 'denied',
      isEmbeddedIframe: true,
    }),
    'iframe-restricted'
  );
  assert.equal(
    classifyNotificationEnvironment({
      hasNotificationApi: true,
      permission: 'default',
      isEmbeddedIframe: true,
    }),
    'iframe-restricted'
  );
  assert.equal(
    classifyNotificationEnvironment({
      hasNotificationApi: true,
      permission: 'denied',
      isEmbeddedIframe: false,
    }),
    'denied'
  );
  assert.equal(
    classifyNotificationEnvironment({
      hasNotificationApi: true,
      permission: 'default',
      isEmbeddedIframe: false,
    }),
    'prompt'
  );
});

test('classifyHostEnvironment distinguishes private dev previews from public domains', () => {
  assert.equal(classifyHostEnvironment('localhost'), 'dev-preview');
  assert.equal(classifyHostEnvironment('127.0.0.1'), 'dev-preview');
  assert.equal(
    classifyHostEnvironment('ais-dev-vig3bn6vtuntkcw4puekhp-487064024689.asia-southeast1.run.app'),
    'dev-preview'
  );
  assert.equal(
    classifyHostEnvironment('ais-pre-vig3bn6vtuntkcw4puekhp-487064024689.asia-southeast1.run.app'),
    'shared-preview'
  );
  assert.equal(classifyHostEnvironment('kestrel-chat.vercel.app'), 'public-domain');
  assert.equal(classifyHostEnvironment('chat.example.com'), 'public-domain');
});


