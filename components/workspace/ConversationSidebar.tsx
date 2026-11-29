'use client';

import React, { useMemo, useState } from 'react';
import {
  AtSign,
  Check,
  CheckCheck,
  Clock,
  MessageSquarePlus,
  Pin,
  Plus,
  Search,
  Users,
  VolumeX,
  X,
} from 'lucide-react';
import { UserAvatar } from '@/components/ui/UserAvatar';
import { formatSidebarTime } from '@/lib/messaging/formatters';
import { doesMessageMentionUser } from '@/lib/messaging/mentions';
import type { ConversationSummary } from '@/types/messaging';
import type { WorkspaceNavTab } from './NavigationRail';

export type ConversationFilter = 'all' | 'unread' | 'groups' | 'direct';

interface ConversationSidebarProps {
  conversations: ConversationSummary[];
  activeConversationId: string | null;
  onSelectConversation: (id: string) => void;
  navTab: WorkspaceNavTab;
  typingByConversation: Record<string, string[]>;
  currentUserId: string;
  currentUsername?: string;
  onOpenNewDirect: () => void;
  onOpenNewGroup: () => void;
  connectionStatus: 'connected' | 'connecting' | 'disconnected';
}

export function ConversationSidebar({
  conversations,
  activeConversationId,
  onSelectConversation,
  navTab,
  typingByConversation,
  currentUserId,
  currentUsername,
  onOpenNewDirect,
  onOpenNewGroup,
  connectionStatus,
}: ConversationSidebarProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [filter, setFilter] = useState<ConversationFilter>('all');

  const isGroupsView = navTab === 'groups';

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return conversations
      .filter((c) => {
        if (isGroupsView) return c.type === 'group';
        if (filter === 'unread') return c.unreadCount > 0;
        if (filter === 'groups') return c.type === 'group';
        if (filter === 'direct') return c.type === 'direct';
        return true;
      })
      .filter((c) => {
        if (!q) return true;
        return (
          c.title.toLowerCase().includes(q) ||
          (c.peerUser?.username.toLowerCase().includes(q) ?? false) ||
          (c.lastMessage?.body.toLowerCase().includes(q) ?? false)
        );
      })
      .sort((a, b) => {
        if (a.isPinned !== b.isPinned) return a.isPinned ? -1 : 1;
        return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
      });
  }, [conversations, searchQuery, isGroupsView, filter]);

  const headerTitle = isGroupsView ? 'Groups' : 'Inbox';

  return (
    <aside
      aria-label="Conversations"
      className="flex flex-col w-full md:w-[272px] lg:w-[310px] xl:w-[340px] shrink-0 border-r border-[var(--border-hairline)] bg-[var(--bg-canvas)] h-full min-h-0"
    >
      {/* Header */}
      <div className="px-4 pt-4 pb-3 border-b border-[var(--border-hairline)] space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <h1 className="font-display text-xl font-bold tracking-tight text-[var(--text-primary)] truncate">
              {headerTitle}
            </h1>
            {connectionStatus !== 'connected' && (
              <span className="text-[11px] font-medium text-[var(--status-warning)] whitespace-nowrap">
                {connectionStatus === 'connecting' ? 'Connecting…' : 'Reconnecting…'}
              </span>
            )}
          </div>
          <div className="flex items-center gap-1 shrink-0">
            {isGroupsView ? (
              <button
                type="button"
                onClick={onOpenNewGroup}
                aria-label="New group chat"
                className="h-9 px-3 rounded-lg bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                <span>New Group</span>
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={onOpenNewDirect}
                  aria-label="New direct message"
                  title="New Direct Message"
                  className="w-9 h-9 rounded-lg flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface)] transition-colors"
                >
                  <MessageSquarePlus className="w-[18px] h-[18px]" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={onOpenNewGroup}
                  aria-label="New group chat"
                  title="New Group"
                  className="w-9 h-9 rounded-lg flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface)] transition-colors"
                >
                  <Users className="w-[18px] h-[18px]" aria-hidden="true" />
                </button>
              </>
            )}
          </div>
        </div>

        {/* Search Input */}
        <div className="relative">
          <Search
            className="w-4 h-4 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={isGroupsView ? 'Search groups…' : 'Search conversations…'}
            aria-label={isGroupsView ? 'Search groups' : 'Search conversations'}
            className="w-full h-9 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-workspace)] pl-9 pr-8 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--accent-primary)]/30 focus:border-[var(--accent-primary)] transition"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Clear search"
              className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          )}
        </div>

        {/* Segmented Filter Tabs */}
        {!isGroupsView && (
          <div
            role="tablist"
            aria-label="Conversation filter"
            className="grid grid-cols-4 gap-1 p-1 rounded-lg bg-[var(--bg-surface)]"
          >
            {(
              [
                { id: 'all', label: 'All' },
                { id: 'unread', label: 'Unread' },
                { id: 'direct', label: 'Direct' },
                { id: 'groups', label: 'Groups' },
              ] as const
            ).map((tab) => {
              const active = filter === tab.id;
              return (
                <button
                  key={tab.id}
                  role="tab"
                  type="button"
                  aria-selected={active}
                  onClick={() => setFilter(tab.id)}
                  className={`py-1.5 px-2 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-[var(--bg-workspace)] text-[var(--text-primary)] shadow-xs'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Conversation List */}
      <div className="flex-1 overflow-y-auto px-2 py-2 pb-20 md:pb-3 space-y-0.5">
        {filtered.length === 0 ? (
          <div className="px-4 py-12 text-center space-y-3">
            <div className="w-11 h-11 rounded-full bg-[var(--bg-surface)] mx-auto flex items-center justify-center text-[var(--text-muted)]">
              {isGroupsView ? (
                <Users className="w-5 h-5" aria-hidden="true" />
              ) : (
                <MessageSquarePlus className="w-5 h-5" aria-hidden="true" />
              )}
            </div>
            <div className="space-y-1">
              <p className="text-sm font-medium text-[var(--text-primary)]">
                {searchQuery
                  ? isGroupsView
                    ? 'No matching groups'
                    : 'No matching conversations'
                  : isGroupsView
                    ? 'No groups yet'
                    : filter === 'unread'
                      ? 'All caught up'
                      : 'No conversations yet'}
              </p>
              <p className="text-xs text-[var(--text-muted)]">
                {searchQuery
                  ? 'Try a different name or keyword.'
                  : isGroupsView
                    ? 'Create a group space to chat with multiple people together.'
                    : 'Start a direct message or create a group space.'}
              </p>
            </div>
            {!searchQuery && (isGroupsView || filter === 'all') && (
              <button
                type="button"
                onClick={isGroupsView ? onOpenNewGroup : onOpenNewDirect}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent-primary)] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[var(--accent-primary-hover)] transition-colors"
              >
                {isGroupsView ? (
                  <>
                    <Users className="w-3.5 h-3.5" aria-hidden="true" />
                    Create Group
                  </>
                ) : (
                  <>
                    <MessageSquarePlus className="w-3.5 h-3.5" aria-hidden="true" />
                    Start Conversation
                  </>
                )}
              </button>
            )}
          </div>
        ) : (
          filtered.map((conv) => {
            const isSelected = conv.id === activeConversationId;
            const typingNames = typingByConversation[conv.id] || [];
            const isTyping = typingNames.length > 0;
            const isOwnLast = conv.lastMessage?.senderId === currentUserId;
            const hasUnreadMention =
              conv.type === 'group' &&
              conv.unreadCount > 0 &&
              !isOwnLast &&
              Boolean(conv.lastMessage) &&
              !conv.lastMessage?.deletedAt &&
              doesMessageMentionUser(conv.lastMessage?.body, currentUsername);
            const lastText = conv.lastMessage
              ? conv.lastMessage.deletedAt
                ? 'Message deleted'
                : conv.lastMessage.messageType === 'image' && !conv.lastMessage.body
                  ? 'Photo'
                  : conv.lastMessage.messageType === 'audio' && !conv.lastMessage.body
                    ? 'Voice message'
                    : conv.lastMessage.messageType === 'file' && !conv.lastMessage.body
                      ? 'Attachment'
                      : conv.lastMessage.body
              : 'No messages yet';

            return (
              <button
                key={conv.id}
                type="button"
                onClick={() => onSelectConversation(conv.id)}
                aria-current={isSelected ? 'true' : undefined}
                data-testid={`conv-row-${conv.id}`}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-left transition-colors min-h-[64px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)] ${
                  isSelected
                    ? 'bg-[var(--accent-soft)]'
                    : 'hover:bg-[var(--bg-surface)]'
                }`}
              >
                <UserAvatar
                  name={conv.title}
                  avatarUrl={conv.avatarUrl}
                  size="md"
                  isGroup={conv.type === 'group'}
                  isOnline={conv.peerUser?.isOnline ?? false}
                />

                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-[var(--text-primary)] truncate">
                      {conv.title}
                    </span>
                    <span className="text-[11px] font-mono-tabular text-[var(--text-muted)] shrink-0">
                      {conv.lastMessage
                        ? formatSidebarTime(conv.lastMessage.createdAt)
                        : formatSidebarTime(conv.updatedAt)}
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-2 mt-0.5">
                    <div className="flex items-center gap-1 min-w-0 text-xs text-[var(--text-secondary)]">
                      {isTyping ? (
                        <span className="text-[var(--accent-primary)] font-medium truncate">
                          {conv.type === 'group' ? `${typingNames[0]} is typing…` : 'typing…'}
                        </span>
                      ) : (
                        <>
                          {isOwnLast && conv.lastMessage && !conv.lastMessage.deletedAt && (
                            <span className="shrink-0 text-[var(--text-muted)]">
                              {conv.lastMessage.status === 'sending' ? (
                                <Clock className="w-3 h-3 opacity-80" aria-hidden="true" />
                              ) : conv.lastMessage.status === 'read' ? (
                                <CheckCheck className="w-3.5 h-3.5 text-[var(--status-online)]" aria-hidden="true" />
                              ) : conv.lastMessage.status === 'delivered' ? (
                                <CheckCheck className="w-3.5 h-3.5" aria-hidden="true" />
                              ) : (
                                <Check className="w-3.5 h-3.5" aria-hidden="true" />
                              )}
                            </span>
                          )}
                          {conv.type === 'group' && conv.lastMessage && !isOwnLast && (
                            <span className="font-medium text-[var(--text-primary)] shrink-0">
                              {conv.lastMessage.senderName.split(' ')[0]}:
                            </span>
                          )}
                          <span className="truncate">{lastText}</span>
                        </>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {conv.isMuted && (
                        <VolumeX className="w-3.5 h-3.5 text-[var(--text-muted)]" aria-label="Muted" />
                      )}
                      {conv.isPinned && (
                        <Pin className="w-3 h-3 text-[var(--text-muted)]" aria-label="Pinned" />
                      )}
                      {hasUnreadMention && (
                        <span
                          aria-label="You were mentioned"
                          title="You were mentioned"
                          className="w-5 h-5 rounded-full bg-[var(--accent-soft)] text-[var(--accent-primary)] border border-[var(--accent-primary)]/35 flex items-center justify-center shrink-0"
                        >
                          <AtSign className="w-3 h-3" aria-hidden="true" />
                        </span>
                      )}
                      {conv.unreadCount > 0 && (
                        <span className="min-w-[20px] h-5 px-1.5 rounded-full bg-[var(--accent-primary)] text-white text-[11px] font-semibold font-mono-tabular flex items-center justify-center leading-none">
                          {conv.unreadCount}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              </button>
            );
          })
        )}
      </div>
    </aside>
  );
}
