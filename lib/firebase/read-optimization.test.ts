import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildAttachmentCacheRequestKey,
  computePresenceExpiresAt,
  DEFAULT_PRESENCE_HEARTBEAT_MS,
  DEFAULT_PRESENCE_STALE_MS,
  filterCallableConversationIds,
  isFirestoreQuotaError,
  isUserEffectivelyOnline,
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
  it('throttles heartbeats to 5 minutes and skips hidden, idle, or offline tabs', () => {
    assert.equal(DEFAULT_PRESENCE_HEARTBEAT_MS, 300_000);

    // Hidden tab -> 0 heartbeats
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

    // Idle foreground tab -> 0 heartbeats
    assert.equal(
      shouldRunPresenceUpdate({
        reason: 'heartbeat',
        isVisible: true,
        isIdle: true,
        nextOnlineState: true,
        lastOnlineState: true,
        lastWrittenAtMs: 0,
        nowMs: 500_000,
      }),
      false
    );

    // Already marked offline -> 0 heartbeats
    assert.equal(
      shouldRunPresenceUpdate({
        reason: 'heartbeat',
        isVisible: true,
        isIdle: false,
        nextOnlineState: true,
        lastOnlineState: false,
        lastWrittenAtMs: 0,
        nowMs: 500_000,
      }),
      false
    );

    // Active visible tab under interval -> skip
    assert.equal(
      shouldRunPresenceUpdate({
        reason: 'heartbeat',
        isVisible: true,
        isIdle: false,
        nextOnlineState: true,
        lastOnlineState: true,
        lastWrittenAtMs: 100_000,
        nowMs: 200_000,
      }),
      false
    );

    // Active visible tab at interval -> allow
    assert.equal(
      shouldRunPresenceUpdate({
        reason: 'heartbeat',
        isVisible: true,
        isIdle: false,
        nextOnlineState: true,
        lastOnlineState: true,
        lastWrittenAtMs: 100_000,
        nowMs: 400_000,
      }),
      true
    );
  });

  it('never drops offline transitions, deduplicates redundant writes, and allows immediate return from offline', () => {
    // Duplicate online write suppressed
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

    // Offline transition MUST succeed even if opened < 15s ago so user is never stuck Online
    assert.equal(
      shouldRunPresenceUpdate({
        reason: 'visibility',
        isVisible: false,
        nextOnlineState: false,
        lastOnlineState: true,
        lastWrittenAtMs: 45_000,
        nowMs: 50_000,
      }),
      true
    );

    // Duplicate offline write suppressed
    assert.equal(
      shouldRunPresenceUpdate({
        reason: 'idle',
        isVisible: true,
        nextOnlineState: false,
        lastOnlineState: false,
        lastWrittenAtMs: 45_000,
        nowMs: 500_000,
      }),
      false
    );

    // Idle transition writes offline once
    assert.equal(
      shouldRunPresenceUpdate({
        reason: 'idle',
        isVisible: true,
        nextOnlineState: false,
        lastOnlineState: true,
        lastWrittenAtMs: 45_000,
        nowMs: 500_000,
      }),
      true
    );

    // Activity return from offline marks online immediately when visible
    assert.equal(
      shouldRunPresenceUpdate({
        reason: 'activity',
        isVisible: true,
        nextOnlineState: true,
        lastOnlineState: false,
        lastWrittenAtMs: 500_000,
        nowMs: 505_000,
      }),
      true
    );

    // Network offline / unload marks offline once
    assert.equal(
      shouldRunPresenceUpdate({
        reason: 'offline',
        isVisible: true,
        nextOnlineState: false,
        lastOnlineState: true,
        lastWrittenAtMs: 500_000,
        nowMs: 501_000,
      }),
      true
    );
  });
});

describe('isUserEffectivelyOnline & computePresenceExpiresAt', () => {
  it('automatically expires stale isOnline=true users after 7 minutes with zero Firestore reads', () => {
    assert.equal(DEFAULT_PRESENCE_STALE_MS, 7 * 60 * 1000);
    const nowMs = Date.parse('2026-12-03T12:00:00.000Z');

    // Fresh heartbeat (4 minutes ago) -> Online
    assert.equal(
      isUserEffectivelyOnline({
        isOnline: true,
        lastSeenAt: '2026-12-03T11:56:00.000Z',
        nowMs,
      }),
      true
    );

    // Stale stuck-online user (10 minutes ago) -> Offline
    assert.equal(
      isUserEffectivelyOnline({
        isOnline: true,
        lastSeenAt: '2026-12-03T11:50:00.000Z',
        nowMs,
      }),
      false
    );

    // Stuck-online user from earlier in the day (6 hours ago) -> Offline
    assert.equal(
      isUserEffectivelyOnline({
        isOnline: true,
        lastSeenAt: '2026-12-03T06:00:00.000Z',
        nowMs,
      }),
      false
    );

    // Explicitly offline even with recent lastSeenAt -> Offline
    assert.equal(
      isUserEffectivelyOnline({
        isOnline: false,
        lastSeenAt: '2026-12-03T11:59:50.000Z',
        nowMs,
      }),
      false
    );

    // Missing lastSeenAt -> never assumed stuck online forever
    assert.equal(
      isUserEffectivelyOnline({
        isOnline: true,
        lastSeenAt: null,
        nowMs,
      }),
      false
    );

    // Privacy setting showOnline=false always returns false
    assert.equal(
      isUserEffectivelyOnline({
        isOnline: true,
        lastSeenAt: '2026-12-03T11:59:50.000Z',
        showOnline: false,
        nowMs,
      }),
      false
    );
  });

  it('supports privacy-preserving presenceExpiresAt when lastSeenAt is hidden from display', () => {
    const lastSeenIso = '2026-12-03T11:55:00.000Z';
    const expiresAt = computePresenceExpiresAt(true, lastSeenIso);
    assert.ok(expiresAt !== null);

    // At 12:00 (5 min later) -> still online even though lastSeenAt is hidden (null)
    assert.equal(
      isUserEffectivelyOnline({
        isOnline: true,
        lastSeenAt: null,
        presenceExpiresAt: expiresAt,
        nowMs: Date.parse('2026-12-03T12:00:00.000Z'),
      }),
      true
    );

    // At 12:03 (8 min later) -> automatically expires to offline
    assert.equal(
      isUserEffectivelyOnline({
        isOnline: true,
        lastSeenAt: null,
        presenceExpiresAt: expiresAt,
        nowMs: Date.parse('2026-12-03T12:03:00.000Z'),
      }),
      false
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

