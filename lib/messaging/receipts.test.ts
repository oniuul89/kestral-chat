import test from 'node:test';
import assert from 'node:assert/strict';
import { computeMessageDeliveryStatus } from './receipts';

test('computeMessageDeliveryStatus transitions accurately across sending, sent, delivered, read, failed', () => {
  assert.equal(computeMessageDeliveryStatus('u1', [], 1, true, false), 'sending');
  assert.equal(computeMessageDeliveryStatus('u1', [], 1, false, true), 'failed');
  assert.equal(computeMessageDeliveryStatus('u1', [], 1), 'sent');

  assert.equal(
    computeMessageDeliveryStatus(
      'u1',
      [{ userId: 'u2', deliveredAt: '2026-11-25T10:00:00Z', readAt: null }],
      1
    ),
    'delivered'
  );

  assert.equal(
    computeMessageDeliveryStatus(
      'u1',
      [
        { userId: 'u2', deliveredAt: '2026-11-25T10:00:00Z', readAt: '2026-11-25T10:01:00Z' },
        { userId: 'u3', deliveredAt: '2026-11-25T10:00:00Z', readAt: null },
      ],
      2
    ),
    'delivered'
  );

  assert.equal(
    computeMessageDeliveryStatus(
      'u1',
      [
        { userId: 'u2', deliveredAt: '2026-11-25T10:00:00Z', readAt: '2026-11-25T10:01:00Z' },
        { userId: 'u3', deliveredAt: '2026-11-25T10:00:00Z', readAt: '2026-11-25T10:02:00Z' },
      ],
      2
    ),
    'read'
  );
});
