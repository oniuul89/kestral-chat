import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyCallStartError,
  classifyIncomingCallSignal,
  decideIncomingOfferAction,
  mergeIceServers,
  shouldAcceptIncomingCallOffer,
} from './call-state';

test('decideIncomingOfferAction replies busy when user is already on another call', () => {
  const decision = decideIncomingOfferAction({
    currentUserId: 'user-b',
    currentCall: {
      callId: 'call-ab',
      peerUserId: 'user-a',
      direction: 'incoming',
      status: 'connected',
    },
    incomingCallId: 'call-cb',
    incomingFromUserId: 'user-c',
  });
  assert.equal(decision, 'reply-busy');

  // Also busy while ringing or connecting on another call
  assert.equal(
    decideIncomingOfferAction({
      currentUserId: 'user-b',
      currentCall: {
        callId: 'call-ab',
        peerUserId: 'user-a',
        direction: 'outgoing',
        status: 'ringing',
      },
      incomingCallId: 'call-cb',
      incomingFromUserId: 'user-c',
    }),
    'reply-busy'
  );
});

test('decideIncomingOfferAction accepts incoming ring when idle or ended', () => {
  assert.equal(
    decideIncomingOfferAction({
      currentUserId: 'user-b',
      currentCall: null,
      incomingCallId: 'call-1',
      incomingFromUserId: 'user-a',
    }),
    'accept-ring'
  );
  assert.equal(
    decideIncomingOfferAction({
      currentUserId: 'user-b',
      currentCall: {
        callId: 'call-old',
        peerUserId: 'user-a',
        direction: 'outgoing',
        status: 'busy',
      },
      incomingCallId: 'call-2',
      incomingFromUserId: 'user-c',
    }),
    'accept-ring'
  );
});

test('decideIncomingOfferAction forwards ICE restart offers and ignores duplicate offers for same callId', () => {
  assert.equal(
    decideIncomingOfferAction({
      currentUserId: 'user-b',
      currentCall: {
        callId: 'call-1',
        peerUserId: 'user-a',
        direction: 'incoming',
        status: 'connected',
      },
      incomingCallId: 'call-1',
      incomingFromUserId: 'user-a',
      isIceRestart: true,
    }),
    'forward-renegotiate'
  );

  assert.equal(
    decideIncomingOfferAction({
      currentUserId: 'user-b',
      currentCall: {
        callId: 'call-1',
        peerUserId: 'user-a',
        direction: 'incoming',
        status: 'ringing',
      },
      incomingCallId: 'call-1',
      incomingFromUserId: 'user-a',
      isIceRestart: false,
    }),
    'ignore-duplicate'
  );
});

test('decideIncomingOfferAction resolves simultaneous glare deterministically between two peers', () => {
  const peerA = decideIncomingOfferAction({
    currentUserId: 'user-a',
    currentCall: {
      callId: 'call-a-to-b',
      peerUserId: 'user-b',
      direction: 'outgoing',
      status: 'ringing',
    },
    incomingCallId: 'call-b-to-a',
    incomingFromUserId: 'user-b',
  });
  const peerB = decideIncomingOfferAction({
    currentUserId: 'user-b',
    currentCall: {
      callId: 'call-b-to-a',
      peerUserId: 'user-a',
      direction: 'outgoing',
      status: 'ringing',
    },
    incomingCallId: 'call-a-to-b',
    incomingFromUserId: 'user-a',
  });
  assert.equal(peerA, 'resolve-glare-keep-outgoing');
  assert.equal(peerB, 'resolve-glare-accept');
});

test('classifyIncomingCallSignal detects busy, declined, hangup, answer, and renegotiation offers', () => {
  assert.equal(classifyIncomingCallSignal({ kind: 'busy' }), 'busy');
  assert.equal(classifyIncomingCallSignal({ kind: 'reject', reason: 'busy' }), 'busy');
  assert.equal(classifyIncomingCallSignal({ kind: 'reject' }), 'rejected');
  assert.equal(classifyIncomingCallSignal({ kind: 'hangup' }), 'hangup');
  assert.equal(classifyIncomingCallSignal({ kind: 'answer' }), 'answer');
  assert.equal(classifyIncomingCallSignal({ kind: 'ice-candidate' }), 'ice-candidate');
  assert.equal(
    classifyIncomingCallSignal({ kind: 'offer', iceRestart: true }),
    'renegotiate-offer'
  );
});

test('shouldAcceptIncomingCallOffer never drops live offers due to client clock skew', () => {
  const now = 1_700_000_000_000;
  // Client clock is 5 minutes ahead of server, but this is a live real-time offer -> MUST accept!
  assert.equal(
    shouldAcceptIncomingCallOffer({
      isInitialSnapshot: false,
      createdAtMs: now - 300_000,
      nowMs: now,
    }),
    true
  );

  // Initial page-load snapshot ignores truly stale offers from 5 minutes ago
  assert.equal(
    shouldAcceptIncomingCallOffer({
      isInitialSnapshot: true,
      createdAtMs: now - 300_000,
      nowMs: now,
    }),
    false
  );

  // Initial page-load snapshot accepts recent offers within 90s
  assert.equal(
    shouldAcceptIncomingCallOffer({
      isInitialSnapshot: true,
      createdAtMs: now - 15_000,
      nowMs: now,
    }),
    true
  );
});

test('classifyCallStartError distinguishes mic denied, missing mic, busy mic, and signaling errors', () => {
  assert.match(
    classifyCallStartError({ name: 'NotAllowedError' }, 'outgoing'),
    /permission was blocked/i
  );
  assert.match(
    classifyCallStartError({ name: 'NotFoundError' }, 'outgoing'),
    /No microphone was detected/i
  );
  assert.match(
    classifyCallStartError({ name: 'NotReadableError' }, 'incoming'),
    /currently in use/i
  );
  assert.match(
    classifyCallStartError(new Error('Cannot call while blocked'), 'outgoing'),
    /blocked/i
  );
});

test('mergeIceServers includes STUN + fallback TURN when no dedicated TURN is supplied and avoids duplicates', () => {
  const fallback = mergeIceServers(null, true);
  assert.ok(fallback.some((s) => String(s.urls).startsWith('stun:')));
  assert.ok(fallback.some((s) => String(s.urls).startsWith('turn:')));

  const dedicated = mergeIceServers(
    [
      {
        urls: 'turns:custom.turn.example:443',
        username: 'u1',
        credential: 'c1',
      },
    ],
    true
  );
  assert.ok(dedicated.some((s) => String(s.urls) === 'turns:custom.turn.example:443'));
  // Should NOT append public OpenRelay fallback when dedicated TURN is already present
  assert.equal(
    dedicated.some((s) => String(s.urls).includes('openrelay.metered.ca:443')),
    false
  );
});
