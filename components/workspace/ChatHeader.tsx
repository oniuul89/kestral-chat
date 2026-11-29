'use client';

import React, { useState } from 'react';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import {
  ArrowLeft,
  Bell,
  BellOff,
  Eraser,
  MailOpen,
  MoreVertical,
  PanelRight,
  Pencil,
  Phone,
  Pin,
  Search,
  X,
} from 'lucide-react';
import { UserAvatar } from '@/components/ui/UserAvatar';
import { formatLastSeen } from '@/lib/messaging/formatters';
import type { ConversationSummary } from '@/types/messaging';

interface ChatHeaderProps {
  conversation: ConversationSummary;
  typingUsers: string[];
  onBackMobile: () => void;
  onToggleInfo: () => void;
  infoOpen: boolean;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  onStartCall: () => void;
  callDisabled?: boolean;
  onTogglePin: () => void;
  onToggleMute: () => void;
  onMarkUnread: () => void;
  onClearHistory: () => void;
  onEditMyGroupName?: () => void;
}

export function ChatHeader({
  conversation,
  typingUsers,
  onBackMobile,
  onToggleInfo,
  infoOpen,
  searchQuery,
  onSearchChange,
  onStartCall,
  callDisabled = false,
  onTogglePin,
  onToggleMute,
  onMarkUnread,
  onClearHistory,
  onEditMyGroupName,
}: ChatHeaderProps) {
  const [searchOpen, setSearchOpen] = useState(false);

  const onlineMembersCount = conversation.members.filter((m) => m.isOnline).length;
  const statusText = useMemoStatus();

  function useMemoStatus(): string {
    if (typingUsers.length > 0) {
      return conversation.type === 'group'
        ? `${typingUsers.join(', ')} typing…`
        : 'typing…';
    }
    if (conversation.type === 'group') {
      return `${conversation.members.length} members${
        onlineMembersCount > 0 ? ` · ${onlineMembersCount} online` : ''
      }`;
    }
    if (conversation.peerUser?.isOnline) return 'Online';
    return formatLastSeen(conversation.peerUser?.lastSeenAt ?? null);
  }

  return (
    <header className="shrink-0 border-b border-[var(--border-hairline)] bg-[var(--bg-workspace)]">
      <div className="flex items-center justify-between gap-3 px-3 sm:px-5 h-16">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={onBackMobile}
            aria-label="Back to conversations"
            className="md:hidden w-11 h-11 -ml-1.5 rounded-xl flex items-center justify-center text-[var(--text-secondary)] hover:bg-[var(--bg-surface)]"
          >
            <ArrowLeft className="w-5 h-5" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={onToggleInfo}
            className="flex items-center gap-3 min-w-0 text-left rounded-xl p-1 -ml-1 hover:bg-[var(--bg-surface)] transition-colors"
          >
            <UserAvatar
              name={conversation.title}
              avatarUrl={conversation.avatarUrl}
              size="md"
              isGroup={conversation.type === 'group'}
              isOnline={conversation.peerUser?.isOnline ?? false}
            />
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <h2 className="font-display text-base font-semibold text-[var(--text-primary)] truncate">
                  {conversation.title}
                </h2>
              </div>
              <p
                className={`text-xs truncate ${
                  typingUsers.length > 0
                    ? 'text-[var(--accent-primary)] font-medium'
                    : conversation.peerUser?.isOnline
                      ? 'text-[var(--status-online)] font-medium'
                      : 'text-[var(--text-muted)]'
                }`}
              >
                {statusText}
              </p>
            </div>
          </button>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {conversation.type === 'direct' && (
            <button
              type="button"
              onClick={onStartCall}
              disabled={callDisabled}
              aria-label={callDisabled ? 'Already on a call' : 'Start audio call'}
              title={callDisabled ? 'Already on a call' : 'Audio call'}
              className="w-10 h-10 rounded-lg flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface)] transition-colors disabled:opacity-45 disabled:cursor-not-allowed"
            >
              <Phone className="w-[18px] h-[18px]" aria-hidden="true" />
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              if (searchOpen) onSearchChange('');
              setSearchOpen((v) => !v);
            }}
            aria-label="Search within conversation"
            aria-expanded={searchOpen}
            title="Search messages"
            className={`w-10 h-10 rounded-lg flex items-center justify-center transition-colors ${
              searchOpen
                ? 'bg-[var(--accent-soft)] text-[var(--accent-primary)]'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface)]'
            }`}
          >
            <Search className="w-[18px] h-[18px]" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={onToggleInfo}
            aria-label="Conversation info"
            aria-expanded={infoOpen}
            title="Conversation details"
            className={`w-10 h-10 rounded-lg flex items-center justify-center transition-colors ${
              infoOpen
                ? 'bg-[var(--accent-soft)] text-[var(--accent-primary)]'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface)]'
            }`}
          >
            <PanelRight className="w-[18px] h-[18px]" aria-hidden="true" />
          </button>

          <DropdownMenu.Root>
            <DropdownMenu.Trigger asChild>
              <button
                type="button"
                aria-label="More conversation actions"
                className="w-10 h-10 rounded-lg flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface)] transition-colors"
              >
                <MoreVertical className="w-[18px] h-[18px]" aria-hidden="true" />
              </button>
            </DropdownMenu.Trigger>

            <DropdownMenu.Portal>
              <DropdownMenu.Content
                align="end"
                sideOffset={6}
                className="z-50 min-w-[196px] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] p-1.5 shadow-lg text-sm"
              >
                {conversation.type === 'group' && onEditMyGroupName && (
                  <DropdownMenu.Item
                    onSelect={onEditMyGroupName}
                    className="flex items-center gap-2.5 px-3 py-2 rounded-lg text-[var(--text-primary)] hover:bg-[var(--bg-surface)] outline-none cursor-pointer"
                  >
                    <Pencil className="w-4 h-4 text-[var(--text-secondary)]" aria-hidden="true" />
                    <span>My group name</span>
                  </DropdownMenu.Item>
                )}
                <DropdownMenu.Item
                  onSelect={onTogglePin}
                  className="flex items-center gap-2.5 px-3 py-2 rounded-lg text-[var(--text-primary)] hover:bg-[var(--bg-surface)] outline-none cursor-pointer"
                >
                  <Pin className="w-4 h-4 text-[var(--text-secondary)]" aria-hidden="true" />
                  <span>{conversation.isPinned ? 'Unpin chat' : 'Pin chat'}</span>
                </DropdownMenu.Item>
                <DropdownMenu.Item
                  onSelect={onToggleMute}
                  className="flex items-center gap-2.5 px-3 py-2 rounded-lg text-[var(--text-primary)] hover:bg-[var(--bg-surface)] outline-none cursor-pointer"
                >
                  {conversation.isMuted ? (
                    <Bell className="w-4 h-4 text-[var(--text-secondary)]" aria-hidden="true" />
                  ) : (
                    <BellOff className="w-4 h-4 text-[var(--text-secondary)]" aria-hidden="true" />
                  )}
                  <span>{conversation.isMuted ? 'Unmute notifications' : 'Mute notifications'}</span>
                </DropdownMenu.Item>
                <DropdownMenu.Item
                  onSelect={onMarkUnread}
                  className="flex items-center gap-2.5 px-3 py-2 rounded-lg text-[var(--text-primary)] hover:bg-[var(--bg-surface)] outline-none cursor-pointer"
                >
                  <MailOpen className="w-4 h-4 text-[var(--text-secondary)]" aria-hidden="true" />
                  <span>Mark as unread</span>
                </DropdownMenu.Item>
                <DropdownMenu.Separator className="my-1 h-px bg-[var(--border-hairline)]" />
                <DropdownMenu.Item
                  onSelect={onClearHistory}
                  className="flex items-center gap-2.5 px-3 py-2 rounded-lg text-[var(--status-danger)] hover:bg-[var(--status-danger)]/10 outline-none cursor-pointer"
                >
                  <Eraser className="w-4 h-4" aria-hidden="true" />
                  <span>Clear chat history</span>
                </DropdownMenu.Item>
              </DropdownMenu.Content>
            </DropdownMenu.Portal>
          </DropdownMenu.Root>
        </div>
      </div>

      {searchOpen && (
        <div className="px-4 pb-3 pt-1 flex items-center gap-2">
          <div className="relative flex-1">
            <Search
              className="w-4 h-4 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              autoFocus
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Search messages in this conversation…"
              aria-label="Search messages in this conversation"
              className="w-full h-9 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] pl-9 pr-8 text-sm text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--accent-primary)]/30"
            />
          </div>
          <button
            type="button"
            onClick={() => {
              onSearchChange('');
              setSearchOpen(false);
            }}
            aria-label="Close message search"
            className="p-2 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface)]"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      )}
    </header>
  );
}
