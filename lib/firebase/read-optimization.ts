/**
 * Pure, testable Firestore read-optimization utilities.
 * Centralizes TTL caching, in-flight request deduplication, presence throttling,
 * callable conversation filtering, initial delivery guards, and quota error detection.
 */

export const DEFAULT_PROFILE_CACHE_TTL_MS = 20 * 60 * 1000; // 20 minutes
export const DEFAULT_BLOCK_CACHE_TTL_MS = 30 * 60 * 1000; // 30 minutes
export const DEFAULT_PRESENCE_HEARTBEAT_MS = 5 * 60 * 1000; // 5 minutes while actively using app
export const DEFAULT_PRESENCE_IDLE_TIMEOUT_MS = 5 * 60 * 1000; // 5 minutes without interaction -> offline & stop heartbeats
export const DEFAULT_PRESENCE_STALE_MS = 7 * 60 * 1000; // 7 minutes without fresh lastSeenAt -> auto-offline client-side
export const DEFAULT_PRESENCE_HIDE_DEBOUNCE_MS = 12 * 1000; // 12s tab-hide debounce (0 writes on quick tab switches)
export const DEFAULT_PRESENCE_VISIBILITY_COOLDOWN_MS = 15 * 1000; // 15s cooldown for rapid online re-writes
export const PRESENCE_ACTIVITY_EVENT = 'kestrel:presence-activity';
export const DEFAULT_MAX_CALL_SIGNAL_LISTENERS = 20;
export const DEFAULT_ADMIN_TELEMETRY_TTL_MS = 15 * 60 * 1000; // 15 minutes
export const ADMIN_TELEMETRY_CACHE_KEY = 'kestrel_admin_telemetry_cache_v1';

interface CacheEntry<T> {
  value: T;
  cachedAtMs: number;
}

export class TtlDocCache<T> {
  private readonly ttlMs: number;
  private readonly maxEntries: number;
  private readonly store = new Map<string, CacheEntry<T>>();
  private readonly inflight = new Map<string, Promise<T>>();

  constructor(options?: { ttlMs?: number; maxEntries?: number }) {
    this.ttlMs = options?.ttlMs ?? DEFAULT_PROFILE_CACHE_TTL_MS;
    this.maxEntries = options?.maxEntries ?? 300;
  }

  get(key: string, nowMs: number = Date.now()): T | undefined {
    const entry = this.store.get(key);
    if (!entry) return undefined;
    if (nowMs - entry.cachedAtMs >= this.ttlMs) {
      this.store.delete(key);
      return undefined;
    }
    return entry.value;
  }

  hasFresh(key: string, nowMs: number = Date.now()): boolean {
    const entry = this.store.get(key);
    if (!entry) return false;
    if (nowMs - entry.cachedAtMs >= this.ttlMs) {
      this.store.delete(key);
      return false;
    }
    return true;
  }

  set(key: string, value: T, nowMs: number = Date.now()): void {
    // Refresh insertion order for simple FIFO/LRU eviction
    if (this.store.has(key)) {
      this.store.delete(key);
    }
    this.store.set(key, { value, cachedAtMs: nowMs });
    while (this.store.size > this.maxEntries) {
      const oldestKey = this.store.keys().next().value;
      if (oldestKey === undefined) break;
      this.store.delete(oldestKey);
    }
  }

  async getOrFetch(
    key: string,
    fetcher: () => Promise<T>,
    nowMs: number = Date.now()
  ): Promise<T> {
    if (this.hasFresh(key, nowMs)) {
      return this.store.get(key)!.value;
    }

    const existing = this.inflight.get(key);
    if (existing) {
      return existing;
    }

    const promise = fetcher()
      .then((value) => {
        this.set(key, value, Date.now());
        this.inflight.delete(key);
        return value;
      })
      .catch((error) => {
        this.inflight.delete(key);
        throw error;
      });

    this.inflight.set(key, promise);
    return promise;
  }

  invalidate(key: string): void {
    this.store.delete(key);
  }

  clear(): void {
    this.store.clear();
    this.inflight.clear();
  }

  get size(): number {
    return this.store.size;
  }
}

export interface PresenceUpdateDecisionInput {
  reason: 'heartbeat' | 'visibility' | 'idle' | 'activity' | 'unload' | 'offline';
  isVisible: boolean;
  isIdle?: boolean;
  nextOnlineState: boolean;
  lastOnlineState: boolean | null;
  lastWrittenAtMs: number;
  nowMs: number;
  minHeartbeatIntervalMs?: number;
  minVisibilityCooldownMs?: number;
}

/**
 * Decides whether a client should write a presence update to `/users/{uid}`.
 * - Idle tabs & background tabs perform ZERO heartbeats (saving ~99% presence quota).
 * - Leaving/hiding/idling/unloading ALWAYS writes `isOnline: false` once if currently online
 *   so users never get stuck showing "Online" all day.
 * - Duplicate state writes are always suppressed.
 */
export function shouldRunPresenceUpdate(input: PresenceUpdateDecisionInput): boolean {
  const minHeartbeat = input.minHeartbeatIntervalMs ?? DEFAULT_PRESENCE_HEARTBEAT_MS;
  const minVisibility = input.minVisibilityCooldownMs ?? DEFAULT_PRESENCE_VISIBILITY_COOLDOWN_MS;
  const elapsed = input.nowMs - input.lastWrittenAtMs;
  const isIdle = Boolean(input.isIdle);

  if (input.reason === 'unload' || input.reason === 'offline') {
    return input.lastOnlineState !== false;
  }

  if (input.reason === 'idle') {
    return input.lastOnlineState !== false;
  }

  if (input.reason === 'heartbeat') {
    if (!input.isVisible || isIdle || input.lastOnlineState === false) return false;
    return elapsed >= minHeartbeat;
  }

  // Visibility or activity return: ignore duplicate state writes
  if (input.lastOnlineState === input.nextOnlineState) {
    return false;
  }

  // Never drop an offline transition — a dropped offline write is what leaves users stuck Online!
  if (input.nextOnlineState === false) {
    return true;
  }

  // Returning to online from hidden/idle requires the tab to be visible
  if (!input.isVisible) {
    return false;
  }

  // If already explicitly marked offline, immediately allow coming back online;
  // otherwise guard rapid online re-writes with cooldown.
  if (input.lastOnlineState === false) {
    return true;
  }

  if (input.lastWrittenAtMs > 0 && elapsed < minVisibility) {
    return false;
  }

  return true;
}

function parseTimestampMs(value: string | number | null | undefined): number | null {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null;
  }
  if (typeof value === 'string' && value.trim()) {
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

/**
 * Computes the client-side epoch timestamp (ms) after which an `isOnline: true`
 * flag is considered stale and automatically treated as offline (0 Firestore reads).
 */
export function computePresenceExpiresAt(
  isOnline: boolean,
  lastSeenAt: string | number | null | undefined,
  staleAfterMs: number = DEFAULT_PRESENCE_STALE_MS
): number | null {
  if (!isOnline) return null;
  const lastSeenMs = parseTimestampMs(lastSeenAt);
  if (lastSeenMs === null) return null;
  return lastSeenMs + staleAfterMs;
}

export interface EffectiveOnlineInput {
  isOnline: boolean;
  lastSeenAt?: string | number | null;
  presenceExpiresAt?: number | null;
  showOnline?: boolean;
  nowMs?: number;
  staleAfterMs?: number;
}

/**
 * Determines whether a user is genuinely online right now with ZERO Firestore traffic.
 * Even if their phone died, browser crashed, or tab closed before `isOnline: false`
 * reached Firestore, stale `isOnline: true` flags automatically expire after `staleAfterMs`.
 */
export function isUserEffectivelyOnline(input: EffectiveOnlineInput): boolean {
  if (input.showOnline === false) return false;
  if (!input.isOnline) return false;

  const nowMs = input.nowMs ?? Date.now();
  const staleAfterMs = input.staleAfterMs ?? DEFAULT_PRESENCE_STALE_MS;

  if (typeof input.presenceExpiresAt === 'number' && Number.isFinite(input.presenceExpiresAt)) {
    return nowMs <= input.presenceExpiresAt;
  }

  const lastSeenMs = parseTimestampMs(input.lastSeenAt);
  if (lastSeenMs === null) {
    return false;
  }

  return nowMs - lastSeenMs <= staleAfterMs;
}

export interface CallableConversationLike {
  id: string;
  type: 'direct' | 'group';
  updatedAt: string;
  lastMessage?: { createdAt: string } | null;
}

/**
 * WebRTC voice calls are 1-on-1 direct-chat only.
 * Never attach `/calls` listeners to group chats, and cap to the most recently
 * active direct chats (always including the currently open direct chat).
 */
export function filterCallableConversationIds(
  conversations: CallableConversationLike[],
  options?: {
    activeConversationId?: string | null;
    maxListeners?: number;
  }
): string[] {
  const maxListeners = options?.maxListeners ?? DEFAULT_MAX_CALL_SIGNAL_LISTENERS;
  const activeId = options?.activeConversationId ?? null;

  const direct = conversations.filter((c) => c.type === 'direct');
  const sorted = [...direct].sort((a, b) => {
    const aMs = Date.parse(a.lastMessage?.createdAt || a.updatedAt) || 0;
    const bMs = Date.parse(b.lastMessage?.createdAt || b.updatedAt) || 0;
    return bMs - aMs;
  });

  const selected = sorted.slice(0, maxListeners).map((c) => c.id);

  if (
    activeId &&
    direct.some((c) => c.id === activeId) &&
    !selected.includes(activeId)
  ) {
    if (selected.length >= maxListeners && selected.length > 0) {
      selected[selected.length - 1] = activeId;
    } else {
      selected.push(activeId);
    }
  }

  return selected.sort();
}

export interface InitialDeliveryCheckInput {
  currentUserId: string;
  lastMessageSenderId: string;
  lastMessageCreatedAt: string;
  lastReadAt: string | null;
  lastDeliveredAt?: string | null;
  unreadCount: number;
}

/**
 * Prevents page-refresh write storms where the client re-writes `lastDeliveredAt`
 * for dozens of already-read or already-delivered historical conversations.
 */
export function shouldMarkInitialConversationDelivered(
  input: InitialDeliveryCheckInput
): boolean {
  if (!input.lastMessageSenderId || input.lastMessageSenderId === input.currentUserId) {
    return false;
  }

  const msgMs = Date.parse(input.lastMessageCreatedAt);
  if (!Number.isFinite(msgMs)) {
    return input.unreadCount > 0;
  }

  if (input.lastReadAt) {
    const readMs = Date.parse(input.lastReadAt);
    if (Number.isFinite(readMs) && readMs >= msgMs) {
      return false;
    }
  }

  if (input.lastDeliveredAt) {
    const delivMs = Date.parse(input.lastDeliveredAt);
    if (Number.isFinite(delivMs) && delivMs >= msgMs) {
      return false;
    }
  }

  return input.unreadCount > 0;
}

/**
 * Detects Cloud Firestore daily quota / resource-exhausted errors whether raw or
 * JSON-wrapped by `handleFirestoreError`.
 */
export function isFirestoreQuotaError(error: unknown): boolean {
  if (!error) return false;
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code || '').toLowerCase()
      : '';
  if (code.includes('resource-exhausted')) {
    return true;
  }

  const rawText =
    error instanceof Error
      ? error.message
      : typeof error === 'string'
        ? error
        : String(error);

  const normalized = rawText.toLowerCase();
  return (
    normalized.includes('quota limit exceeded') ||
    normalized.includes('quota exceeded') ||
    normalized.includes('resource-exhausted') ||
    normalized.includes('resource_exhausted') ||
    normalized.includes('free daily read units')
  );
}

export interface CachedAdminTelemetryPayload<TTelemetry> {
  syncedAtMs: number;
  keepRecentDays: number;
  userEmailsByUid: Record<string, string>;
  telemetryByConv: Record<string, TTelemetry>;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export function readCachedAdminTelemetry<TTelemetry>(options: {
  storage: StorageLike | null | undefined;
  keepRecentDays: number;
  nowMs?: number;
  ttlMs?: number;
  cacheKey?: string;
}): CachedAdminTelemetryPayload<TTelemetry> | null {
  const { storage, keepRecentDays } = options;
  if (!storage) return null;
  const nowMs = options.nowMs ?? Date.now();
  const ttlMs = options.ttlMs ?? DEFAULT_ADMIN_TELEMETRY_TTL_MS;
  const cacheKey = options.cacheKey ?? ADMIN_TELEMETRY_CACHE_KEY;

  try {
    const raw = storage.getItem(cacheKey);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CachedAdminTelemetryPayload<TTelemetry>>;
    if (
      typeof parsed.syncedAtMs !== 'number' ||
      !Number.isFinite(parsed.syncedAtMs) ||
      nowMs - parsed.syncedAtMs >= ttlMs
    ) {
      return null;
    }
    if (parsed.keepRecentDays !== keepRecentDays) {
      return null;
    }
    if (
      !parsed.userEmailsByUid ||
      typeof parsed.userEmailsByUid !== 'object' ||
      !parsed.telemetryByConv ||
      typeof parsed.telemetryByConv !== 'object'
    ) {
      return null;
    }
    return {
      syncedAtMs: parsed.syncedAtMs,
      keepRecentDays: parsed.keepRecentDays,
      userEmailsByUid: parsed.userEmailsByUid,
      telemetryByConv: parsed.telemetryByConv,
    };
  } catch {
    return null;
  }
}

export function writeCachedAdminTelemetry<TTelemetry>(options: {
  storage: StorageLike | null | undefined;
  payload: CachedAdminTelemetryPayload<TTelemetry>;
  cacheKey?: string;
}): void {
  const { storage, payload } = options;
  if (!storage) return;
  const cacheKey = options.cacheKey ?? ADMIN_TELEMETRY_CACHE_KEY;
  try {
    storage.setItem(cacheKey, JSON.stringify(payload));
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

export const DEFAULT_GROUP_MEMBERS_CACHE_TTL_MS = 15 * 60 * 1000; // 15 minutes
export const ATTACHMENT_CACHE_NAME = 'kestrel-attachments-v1';

/**
 * Prevents the N^2 group receipt storm (50 recipients writing lastDeliveredAt/lastReadAt
 * to shared /members/{uid} docs on every single message). Shared member receipt writes
 * are strictly limited to 1-on-1 direct chats.
 */
export function shouldWriteSharedMemberReceipt(
  conversationType: 'direct' | 'group' | null | undefined
): boolean {
  return conversationType === 'direct';
}

/**
 * Restricts real-time typing indicators to 1-on-1 direct chats so large groups never
 * burn thousands of reads from ephemeral typing pulses.
 */
export function shouldEnableTypingIndicators(
  conversationType: 'direct' | 'group' | null | undefined
): boolean {
  return conversationType === 'direct';
}

/**
 * Only 1-on-1 direct chats (2 member docs) maintain a live onSnapshot on /members
 * for instant blue ticks. Groups load members once via TTL cache and refresh on mutation.
 */
export function shouldSubscribeLiveMembers(
  conversationType: 'direct' | 'group' | null | undefined
): boolean {
  return conversationType === 'direct';
}

/**
 * Converts a Firestore attachment URI (`kestrel-att://<convId>/<attId>`) into a
 * valid synthetic HTTPS URL for browser Cache Storage (`caches.open(...)`).
 */
export function buildAttachmentCacheRequestKey(url: string): string | null {
  if (!url || !url.startsWith('kestrel-att://')) return null;
  const rest = url.slice('kestrel-att://'.length).trim();
  const [conversationId, attachmentId] = rest.split('/');
  if (!conversationId || !attachmentId) return null;
  return `https://kestrel-attachment.local/v1/${encodeURIComponent(conversationId)}/${encodeURIComponent(attachmentId)}`;
}

