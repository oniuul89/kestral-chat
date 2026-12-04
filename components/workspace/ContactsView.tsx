'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  Ban,
  Loader2,
  MessageSquare,
  Search,
  UserCheck,
  UserMinus,
  UserPlus,
} from 'lucide-react';
import { UserAvatar } from '@/components/ui/UserAvatar';
import { formatLastSeen } from '@/lib/messaging/formatters';
import {
  searchUsersByUsername,
  subscribeBlocks,
  subscribeContacts,
  toggleBlock,
  toggleContact,
} from '@/lib/firebase/messaging';
import {
  clearAutoContactDismissed,
  markAutoContactDismissed,
} from '@/lib/messaging/auto-contacts';
import { useFirebaseAuth } from '@/components/providers/FirebaseProvider';
import { isUserEffectivelyOnline } from '@/lib/firebase/read-optimization';
import type { PublicProfile } from '@/types/messaging';

interface ContactsViewProps {
  onStartDirectChat: (userId: string) => Promise<void>;
  onNotify: (title: string, tone?: 'info' | 'success' | 'error') => void;
}

export function ContactsView({ onStartDirectChat, onNotify }: ContactsViewProps) {
  const { profile } = useFirebaseAuth();
  const [rawContacts, setContacts] = useState<PublicProfile[]>([]);
  const [blocked, setBlocked] = useState<PublicProfile[]>([]);
  const [query, setQuery] = useState('');
  const [rawSearchResults, setSearchResults] = useState<PublicProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [searching, setSearching] = useState(false);
  const [presenceNowMs, setPresenceNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    const tick = () => {
      if (typeof document === 'undefined' || document.visibilityState === 'visible') {
        setPresenceNowMs(Date.now());
      }
    };
    const interval = setInterval(tick, 60_000);
    document.addEventListener('visibilitychange', tick);
    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', tick);
    };
  }, []);

  const contacts = useMemo(
    () =>
      rawContacts.map((c) => ({
        ...c,
        isOnline: isUserEffectivelyOnline({
          isOnline: c.isOnline,
          lastSeenAt: c.lastSeenAt,
          presenceExpiresAt: c.presenceExpiresAt,
          nowMs: presenceNowMs,
        }),
      })),
    [rawContacts, presenceNowMs]
  );

  const searchResults = useMemo(
    () =>
      rawSearchResults.map((u) => ({
        ...u,
        isOnline: isUserEffectivelyOnline({
          isOnline: u.isOnline,
          lastSeenAt: u.lastSeenAt,
          presenceExpiresAt: u.presenceExpiresAt,
          nowMs: presenceNowMs,
        }),
      })),
    [rawSearchResults, presenceNowMs]
  );

  const contactIds = useMemo(() => new Set(rawContacts.map((c) => c.id)), [rawContacts]);
  const blockedIds = useMemo(() => new Set(blocked.map((b) => b.id)), [blocked]);

  useEffect(() => {
    if (!profile?.id) return;
    let contactsReady = false;
    let blocksReady = false;

    const unsubContacts = subscribeContacts(profile.id, (list) => {
      setContacts(list);
      contactsReady = true;
      if (blocksReady) setLoading(false);
    });
    const unsubBlocks = subscribeBlocks(profile.id, (list) => {
      setBlocked(list);
      blocksReady = true;
      if (contactsReady) setLoading(false);
    });

    const fallbackTimer = setTimeout(() => setLoading(false), 1200);
    return () => {
      clearTimeout(fallbackTimer);
      unsubContacts();
      unsubBlocks();
    };
  }, [profile?.id]);

  useEffect(() => {
    if (!profile?.id || query.trim().length < 2) {
      return;
    }
    const timer = setTimeout(async () => {
      setSearching(true);
      try {
        const users = await searchUsersByUsername(query, profile.id, contactIds, blockedIds);
        setSearchResults(users);
      } catch (err) {
        onNotify(err instanceof Error ? err.message : 'Search failed', 'error');
      } finally {
        setSearching(false);
      }
    }, 220);
    return () => clearTimeout(timer);
  }, [query, profile?.id, contactIds, blockedIds, onNotify]);

  const handleToggleContact = async (userId: string, add: boolean) => {
    if (!profile?.id) return;
    if (add) {
      clearAutoContactDismissed(profile.id, userId);
    } else {
      markAutoContactDismissed(profile.id, userId);
    }
    await toggleContact(profile.id, userId, add);
    setSearchResults((prev) =>
      prev.map((u) => (u.id === userId ? { ...u, isContact: add } : u))
    );
    onNotify(add ? 'Added to contacts' : 'Removed from contacts', 'success');
  };

  const handleUnblock = async (userId: string) => {
    if (!profile?.id) return;
    await toggleBlock(profile.id, userId, false);
    onNotify('User unblocked', 'info');
  };

  return (
    <div className="flex-1 h-full overflow-y-auto bg-[var(--bg-workspace)] px-4 sm:px-8 py-6 pb-24 md:pb-8">
      <div className="max-w-3xl mx-auto space-y-8">
        <div>
          <h1 className="font-display text-2xl font-bold text-[var(--text-primary)]">
            Contacts &amp; Directory
          </h1>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            People you message or call are saved here automatically, or search by username.
          </p>
        </div>

        {/* Search Directory */}
        <section className="space-y-3">
          <div className="relative">
            <Search
              className="w-4 h-4 text-[var(--text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2"
              aria-hidden="true"
            />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search by username or name (min 2 characters)…"
              aria-label="Search users by username"
              className="w-full h-11 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] pl-10 pr-4 text-sm text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--accent-primary)]/30"
            />
          </div>

          {searching && (
            <div className="flex items-center gap-2 text-xs text-[var(--text-muted)] py-2">
              <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
              Searching directory…
            </div>
          )}

          {query.trim().length >= 2 && !searching && searchResults.length === 0 && (
            <p className="text-xs text-[var(--text-muted)] py-2">
              No discoverable users found matching &ldquo;{query.trim()}&rdquo;.
            </p>
          )}

          {query.trim().length >= 2 && searchResults.length > 0 && (
            <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] divide-y divide-[var(--border-hairline)]">
              {searchResults.map((user) => (
                <div key={user.id} className="flex items-center justify-between gap-3 p-3.5">
                  <div className="flex items-center gap-3 min-w-0">
                    <UserAvatar
                      name={user.displayName}
                      avatarUrl={user.avatarUrl}
                      size="md"
                      isOnline={user.isOnline}
                    />
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-[var(--text-primary)] truncate">
                        {user.displayName}
                      </p>
                      <p className="text-xs text-[var(--text-muted)] truncate">
                        @{user.username}
                        {user.bio ? ` · ${user.bio}` : ''}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleToggleContact(user.id, !user.isContact)}
                      className="h-9 px-3 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-workspace)] text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-surface)] inline-flex items-center gap-1.5"
                    >
                      {user.isContact ? (
                        <>
                          <UserCheck className="w-3.5 h-3.5 text-[var(--status-online)]" aria-hidden="true" />
                          Saved
                        </>
                      ) : (
                        <>
                          <UserPlus className="w-3.5 h-3.5" aria-hidden="true" />
                          Add
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => onStartDirectChat(user.id)}
                      className="h-9 px-3 rounded-lg bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-white text-xs font-semibold inline-flex items-center gap-1.5"
                    >
                      <MessageSquare className="w-3.5 h-3.5" aria-hidden="true" />
                      Message
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Saved Contacts */}
        <section className="space-y-3">
          <h2 className="text-sm font-semibold text-[var(--text-primary)]">
            Saved Contacts ({contacts.length})
          </h2>
          {loading ? (
            <div className="py-8 flex justify-center">
              <Loader2 className="w-5 h-5 animate-spin text-[var(--accent-primary)]" />
            </div>
          ) : contacts.length === 0 ? (
            <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-8 text-center text-sm text-[var(--text-muted)]">
              No saved contacts yet. Start a message or call and people will appear here automatically.
            </div>
          ) : (
            <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] divide-y divide-[var(--border-hairline)]">
              {contacts.map((c) => (
                <div key={c.id} className="flex items-center justify-between gap-3 p-3.5">
                  <div className="flex items-center gap-3 min-w-0">
                    <UserAvatar
                      name={c.displayName}
                      avatarUrl={c.avatarUrl}
                      size="md"
                      isOnline={c.isOnline}
                    />
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-[var(--text-primary)] truncate">
                        {c.displayName}
                      </p>
                      <p className="text-xs text-[var(--text-muted)] truncate">
                        @{c.username} · {c.isOnline ? 'Online' : formatLastSeen(c.lastSeenAt)}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleToggleContact(c.id, false)}
                      aria-label={`Remove ${c.displayName} from contacts`}
                      className="w-9 h-9 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-workspace)] flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--status-danger)]"
                    >
                      <UserMinus className="w-4 h-4" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onStartDirectChat(c.id)}
                      className="h-9 px-3.5 rounded-lg bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-white text-xs font-semibold inline-flex items-center gap-1.5"
                    >
                      <MessageSquare className="w-3.5 h-3.5" aria-hidden="true" />
                      Chat
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Blocked Users */}
        {blocked.length > 0 && (
          <section className="space-y-3">
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">
              Blocked Users ({blocked.length})
            </h2>
            <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] divide-y divide-[var(--border-hairline)]">
              {blocked.map((b) => (
                <div key={b.id} className="flex items-center justify-between gap-3 p-3.5">
                  <div className="flex items-center gap-3 min-w-0">
                    <Ban className="w-4 h-4 text-[var(--status-danger)] shrink-0" aria-hidden="true" />
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-[var(--text-primary)] truncate">
                        {b.displayName}
                      </p>
                      <p className="text-xs text-[var(--text-muted)]">@{b.username}</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleUnblock(b.id)}
                    className="h-8 px-3 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-workspace)] text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-surface)]"
                  >
                    Unblock
                  </button>
                </div>
              ))}
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
