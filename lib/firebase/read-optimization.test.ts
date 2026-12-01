import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildAttachmentCacheRequestKey,
  DEFAULT_PRESENCE_HEARTBEAT_MS,
  filterCallableConversationIds,
  isFirestoreQuotaError,
  readCachedAdminTelemetry,
  shouldEnableTypingIndicators,
  shouldMarkInitialConversationDelivered,
  shouldRunPresenceUpdate,
  shouldSubscribeLiveMembers,
  shouldWriteSharedMemberReceipt,
  TtlDocCache,
  writeCachedAdminTelemetry,
  type StorageLike,
} from './read-optimization';

function createMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      map.set(k, v);
    },
    removeItem: (k) => {
      map.delete(k);
    },
  };
}

describe('TtlDocCache', () => {
  it('deduplicates concurrent in-flight fetches and serves cached values within TTL', async () => {
    const cache = new TtlDocCache<{ name: string } | null>({ ttlMs: 60_000, maxEntries: 10 });
    let calls = 0;

    const fetcher = async () => {
      calls += 1;
      await new Promise((r) => setTimeout(r, 15));
      return { name: 'Alice' };
    };

    const [a, b, c] = await Promise.all([
      cache.getOrFetch('u1', fetcher, 1000),
      cache.getOrFetch('u1', fetcher, 1000),
      cache.getOrFetch('u1', fetcher, 1000),
    ]);

    assert.equal(calls, 1);
    assert.deepEqual(a, { name: 'Alice' });
    assert.deepEqual(b, { name: 'Alice' });
    assert.deepEqual(c, { name: 'Alice' });

    const cached = await cache.getOrFetch('u1', fetcher, Date.now() + 1000);
    assert.equal(calls, 1);
    assert.deepEqual(cached, { name: 'Alice' });
  });

  it('expires stale entries after TTL and evicts oldest entries past maxEntries', () => {
    const cache = new TtlDocCache<string>({ ttlMs: 5_000, maxEntries: 2 });
    cache.set('k1', 'v1', 1_000);
    cache.set('k2', 'v2', 1_000);
    cache.set('k3', 'v3', 1_000);

    assert.equal(cache.get('k1', 2_000), undefined);
    assert.equal(cache.get('k2', 2_000), 'v2');
    assert.equal(cache.get('k3', 2_000), 'v3');

    // Past TTL
    assert.equal(cache.get('k2', 6_500), undefined);
  });

  it('caches null results for missing docs so repeated lookups do not re-hit Firestore', async () => {
    const cache = new TtlDocCache<string | null>({ ttlMs: 60_000 });
    let calls = 0;
    const first = await cache.getOrFetch('missing', async () => {
      calls += 1;
      return null;
    });
    const second = await cache.getOrFetch('missing', async () => {
      calls += 1;
      return 'later';
    });

    assert.equal(calls, 1);
    assert.equal(first, null);
    assert.equal(second, null);
  });
});

describe('shouldRunPresenceUpdate', () => {
  it('throttles heartbeats to 5 minutes and skips hidden tabs', () => {
    assert.equal(DEFAULT_PRESENCE_HEARTBEAT_MS, 300_000);

    assert.equal(
      shouldRunPresenceUpdate({
        reason: 'heartbeat',
        isVisible: false,
        nextOnlineState: true,
        lastOnlineState: true,
        lastWrittenAtMs: 0,
        nowMs: 500_000,
      }),
      false
    );

    assert.equal(
      shouldRunPresenceUpdate({
        reason: 'heartbeat',
        isVisible: true,
        nextOnlineState: true,
        lastOnlineState: true,
        lastWrittenAtMs: 100_000,
        nowMs: 200_000, // only 100s elapsed
      }),
      false
    );

    assert.equal(
      shouldRunPresenceUpdate({
        reason: 'heartbeat',
        isVisible: true,
        nextOnlineState: true,
        lastOnlineState: true,
        lastWrittenAtMs: 100_000,
        nowMs: 400_000, // 300s elapsed
      }),
      true
    );
  });

  it('debounces rapid tab switches and avoids duplicate online/offline writes', () => {
    assert.equal(
      shouldRunPresenceUpdate({
        reason: 'visibility',
        isVisible: true,
        nextOnlineState: true,
        lastOnlineState: true,
        lastWrittenAtMs: 0,
        nowMs: 50_000,
      }),
      false
    );

    assert.equal(
      shouldRunPresenceUpdate({
        reason: 'visibility',
        isVisible: false,
        nextOnlineState: false,
        lastOnlineState: true,
        lastWrittenAtMs: 45_000,
        nowMs: 50_000, // only 5s elapsed
      }),
      false
    );

    assert.equal(
      shouldRunPresenceUpdate({
        reason: 'visibility',
        isVisible: false,
        nextOnlineState: false,
        lastOnlineState: true,
        lastWrittenAtMs: 30_000,
        nowMs: 50_000, // 20s elapsed
      }),
      true
    );
  });
});

describe('filterCallableConversationIds', () => {
  it('excludes all group conversations and caps direct conversations to the most recent ones', () => {
    const convs = [
      { id: 'grp_1', type: 'group' as const, updatedAt: '2026-11-29T10:00:00.000Z' },
      { id: 'dm_old', type: 'direct' as const, updatedAt: '2026-10-01T10:00:00.000Z' },
      { id: 'dm_new', type: 'direct' as const, updatedAt: '2026-11-29T11:00:00.000Z' },
      { id: 'dm_mid', type: 'direct' as const, updatedAt: '2026-11-20T11:00:00.000Z' },
    ];

    const ids = filterCallableConversationIds(convs, { maxListeners: 2 });
    assert.deepEqual(ids, ['dm_mid', 'dm_new']);

    // Active direct conversation is always preserved even if older
    const withActive = filterCallableConversationIds(convs, {
      activeConversationId: 'dm_old',
      maxListeners: 2,
    });
    assert.deepEqual(withActive, ['dm_new', 'dm_old']);
  });
});

describe('shouldMarkInitialConversationDelivered', () => {
  it('skips already-read, already-delivered, and self-sent conversations on initial load', () => {
    // Self-sent
    assert.equal(
      shouldMarkInitialConversationDelivered({
        currentUserId: 'me',
        lastMessageSenderId: 'me',
        lastMessageCreatedAt: '2026-11-29T10:00:00.000Z',
        lastReadAt: null,
        unreadCount: 0,
      }),
      false
    );

    // Already read
    assert.equal(
      shouldMarkInitialConversationDelivered({
        currentUserId: 'me',
        lastMessageSenderId: 'peer',
        lastMessageCreatedAt: '2026-11-29T10:00:00.000Z',
        lastReadAt: '2026-11-29T10:01:00.000Z',
        unreadCount: 0,
      }),
      false
    );

    // Already delivered
    assert.equal(
      shouldMarkInitialConversationDelivered({
        currentUserId: 'me',
        lastMessageSenderId: 'peer',
        lastMessageCreatedAt: '2026-11-29T10:00:00.000Z',
        lastReadAt: null,
        lastDeliveredAt: '2026-11-29T10:00:05.000Z',
        unreadCount: 1,
      }),
      false
    );

    // Genuinely unread and undelivered
    assert.equal(
      shouldMarkInitialConversationDelivered({
        currentUserId: 'me',
        lastMessageSenderId: 'peer',
        lastMessageCreatedAt: '2026-11-29T10:00:00.000Z',
        lastReadAt: '2026-11-29T09:00:00.000Z',
        lastDeliveredAt: '2026-11-29T09:00:00.000Z',
        unreadCount: 1,
      }),
      true
    );
  });
});

describe('isFirestoreQuotaError', () => {
  it('detects both raw Firestore resource-exhausted errors and JSON-wrapped quota errors', () => {
    assert.equal(isFirestoreQuotaError({ code: 'resource-exhausted' }), true);
    assert.equal(
      isFirestoreQuotaError(
        new Error(
          JSON.stringify({
            error:
              "Quota limit exceeded. Cause - Quota exceeded for quota metric 'Free daily read units per project (free tier database)'",
            operationType: 'list',
          })
        )
      ),
      true
    );
    assert.equal(isFirestoreQuotaError(new Error('Missing or insufficient permissions.')), false);
    assert.equal(isFirestoreQuotaError(null), false);
  });
});

describe('AdminTelemetryCache', () => {
  it('reads fresh cached telemetry matching keepRecentDays and invalidates on expiry or window change', () => {
    const storage = createMemoryStorage();
    writeCachedAdminTelemetry({
      storage,
      payload: {
        syncedAtMs: 10_000,
        keepRecentDays: 3,
        userEmailsByUid: { u1: 'a@example.com' },
        telemetryByConv: { c1: { count: 5 } },
      },
    });

    const hit = readCachedAdminTelemetry<{ count: number }>({
      storage,
      keepRecentDays: 3,
      nowMs: 20_000,
      ttlMs: 60_000,
    });
    assert.ok(hit);
    assert.equal(hit.userEmailsByUid.u1, 'a@example.com');
    assert.equal(hit.telemetryByConv.c1.count, 5);

    // Different keepRecentDays misses cache
    assert.equal(
      readCachedAdminTelemetry({
        storage,
        keepRecentDays: 7,
        nowMs: 20_000,
        ttlMs: 60_000,
      }),
      null
    );

    // Expired cache misses
    assert.equal(
      readCachedAdminTelemetry({
        storage,
        keepRecentDays: 3,
        nowMs: 80_000,
        ttlMs: 60_000,
      }),
      null
    );
  });
});

describe('Group vs Direct Extreme Read Guards', () => {
  it('restricts shared member receipts, live member listeners, and typing indicators to direct chats only', () => {
    assert.equal(shouldWriteSharedMemberReceipt('direct'), true);
    assert.equal(shouldWriteSharedMemberReceipt('group'), false);
    assert.equal(shouldWriteSharedMemberReceipt(null), false);

    assert.equal(shouldEnableTypingIndicators('direct'), true);
    assert.equal(shouldEnableTypingIndicators('group'), false);

    assert.equal(shouldSubscribeLiveMembers('direct'), true);
    assert.equal(shouldSubscribeLiveMembers('group'), false);
  });

  it('builds valid Cache Storage URLs for Firestore attachment URIs and ignores non-Firestore URLs', () => {
    assert.equal(
      buildAttachmentCacheRequestKey('kestrel-att://conv_123/att_456'),
      'https://kestrel-attachment.local/v1/conv_123/att_456'
    );
    assert.equal(buildAttachmentCacheRequestKey('data:image/png;base64,abc'), null);
    assert.equal(buildAttachmentCacheRequestKey('https://example.com/a.png'), null);
    assert.equal(buildAttachmentCacheRequestKey('kestrel-att://onlyconv'), null);
  });
});

