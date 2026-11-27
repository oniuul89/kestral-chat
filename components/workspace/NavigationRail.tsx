'use client';

import React from 'react';
import {
  Loader2,
  LogOut,
  MessageSquare,
  Moon,
  Settings,
  ShieldCheck,
  Sun,
  UserPlus,
  Users,
} from 'lucide-react';
import { KestrelLogo } from '@/components/brand/KestrelLogo';
import { UserAvatar } from '@/components/ui/UserAvatar';
import { PWAInstallButton } from '@/components/pwa/PWAInstallButton';
import { useTheme } from '@/components/providers/ThemeProvider';
import type { UserProfile } from '@/types/messaging';

export type WorkspaceNavTab = 'chats' | 'contacts' | 'groups' | 'settings' | 'admin';

interface NavigationRailProps {
  activeTab: WorkspaceNavTab;
  onSelectTab: (tab: WorkspaceNavTab) => void;
  totalUnread: number;
  currentUser: UserProfile;
  onSignOut: () => void;
  signingOut?: boolean;
  hideMobileBar?: boolean;
  isAdmin?: boolean;
}

export function NavigationRail({
  activeTab,
  onSelectTab,
  totalUnread,
  currentUser,
  onSignOut,
  signingOut = false,
  hideMobileBar = false,
  isAdmin = false,
}: NavigationRailProps) {
  const { resolvedTheme, toggleTheme } = useTheme();

  const navItems: {
    id: WorkspaceNavTab;
    label: string;
    shortLabel?: string;
    icon: React.ComponentType<{ className?: string }>;
    badge?: number;
  }[] = [
    { id: 'chats', label: 'Inbox', icon: MessageSquare, badge: totalUnread },
    { id: 'contacts', label: 'Contacts', icon: UserPlus },
    { id: 'groups', label: 'Groups', icon: Users },
    { id: 'settings', label: 'Settings', icon: Settings },
    ...(isAdmin ? [{ id: 'admin' as const, label: 'Admin Panel', shortLabel: 'Admin', icon: ShieldCheck }] : []),
  ];

  return (
    <>
      {/* Desktop / Tablet Vertical Navigation Sidebar with clear labels */}
      <nav
        aria-label="Primary Navigation"
        className="hidden md:flex flex-col justify-between w-[88px] lg:w-[200px] shrink-0 border-r border-[var(--border-hairline)] bg-[var(--bg-canvas)] py-4 px-2 lg:px-3 select-none"
      >
        <div className="flex flex-col gap-5 w-full min-w-0">
          <button
            type="button"
            onClick={() => onSelectTab('chats')}
            aria-label="Kestrel Inbox"
            className="flex items-center justify-center lg:justify-start rounded-xl px-1 lg:px-2 py-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)]"
          >
            <span className="lg:hidden">
              <KestrelLogo size={32} />
            </span>
            <span className="hidden lg:inline-flex">
              <KestrelLogo size={30} showWordmark />
            </span>
          </button>

          <div className="flex flex-col gap-1 w-full">
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelectTab(item.id)}
                  aria-label={item.label}
                  aria-current={isActive ? 'page' : undefined}
                  title={item.label}
                  className={`relative w-full rounded-xl flex flex-col lg:flex-row items-center justify-center lg:justify-between gap-1 lg:gap-2.5 px-1.5 lg:px-3 py-2 lg:py-2.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)] ${
                    isActive
                      ? 'bg-[var(--accent-soft)] text-[var(--accent-primary)] font-semibold'
                      : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)] font-medium'
                  }`}
                >
                  <span className="flex flex-col lg:flex-row items-center gap-1 lg:gap-2.5 min-w-0">
                    <Icon className="w-[19px] h-[19px] shrink-0" aria-hidden="true" />
                    <span className="text-[11px] lg:text-[13.5px] leading-tight truncate">
                      <span className="lg:hidden">{item.shortLabel ?? item.label}</span>
                      <span className="hidden lg:inline">{item.label}</span>
                    </span>
                  </span>
                  {typeof item.badge === 'number' && item.badge > 0 && (
                    <span className="absolute top-1 right-2 lg:static min-w-[18px] h-[18px] px-1.5 rounded-full bg-[var(--accent-primary)] text-white text-[10px] font-semibold font-mono-tabular flex items-center justify-center leading-none shrink-0">
                      {item.badge > 99 ? '99+' : item.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex flex-col gap-1.5 pt-3 border-t border-[var(--border-hairline)] w-full min-w-0">
          <div className="flex justify-center lg:justify-start">
            <span className="lg:hidden">
              <PWAInstallButton compact />
            </span>
            <span className="hidden lg:inline-flex">
              <PWAInstallButton />
            </span>
          </div>

          <button
            type="button"
            onClick={toggleTheme}
            aria-label={`Switch to ${resolvedTheme === 'dark' ? 'light' : 'dark'} mode`}
            title={`Switch to ${resolvedTheme === 'dark' ? 'light' : 'dark'} mode`}
            className="w-full rounded-xl flex flex-col lg:flex-row items-center justify-center lg:justify-start gap-1 lg:gap-2.5 px-1.5 lg:px-3 py-2 text-[var(--text-secondary)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)] transition-colors"
          >
            {resolvedTheme === 'dark' ? (
              <Sun className="w-4 h-4 shrink-0" aria-hidden="true" />
            ) : (
              <Moon className="w-4 h-4 shrink-0" aria-hidden="true" />
            )}
            <span className="text-[11px] lg:text-[13px] font-medium leading-tight truncate">
              <span className="lg:hidden">Theme</span>
              <span className="hidden lg:inline">
                {resolvedTheme === 'dark' ? 'Light mode' : 'Dark mode'}
              </span>
            </span>
          </button>

          <button
            type="button"
            onClick={() => onSelectTab('settings')}
            aria-label={`Edit profile & photo for ${currentUser.displayName}`}
            title="Edit profile & photo"
            className="w-full rounded-xl flex flex-col lg:flex-row items-center justify-center lg:justify-start gap-1 lg:gap-2.5 px-1.5 lg:px-2.5 py-2 hover:bg-[var(--bg-surface)] transition-colors min-w-0 text-left"
          >
            <UserAvatar
              name={currentUser.displayName}
              avatarUrl={currentUser.avatarUrl}
              size="sm"
              isOnline={true}
            />
            <span className="lg:hidden text-[11px] font-medium text-[var(--text-secondary)] leading-tight truncate max-w-full">
              Profile
            </span>
            <span className="hidden lg:flex flex-col min-w-0">
              <span className="text-xs font-semibold text-[var(--text-primary)] truncate">
                {currentUser.displayName}
              </span>
              <span className="text-[11px] text-[var(--text-muted)] truncate">
                @{currentUser.username}
              </span>
            </span>
          </button>

          <button
            type="button"
            onClick={onSignOut}
            disabled={signingOut}
            aria-label={signingOut ? 'Signing out' : 'Sign out'}
            title={signingOut ? 'Signing out…' : 'Sign out'}
            className="w-full rounded-xl flex flex-col lg:flex-row items-center justify-center lg:justify-start gap-1 lg:gap-2.5 px-1.5 lg:px-3 py-2 text-[var(--text-muted)] hover:text-[var(--status-danger)] hover:bg-[var(--bg-surface)] transition-colors disabled:opacity-50"
          >
            {signingOut ? (
              <Loader2 className="w-4 h-4 animate-spin shrink-0" aria-hidden="true" />
            ) : (
              <LogOut className="w-4 h-4 shrink-0" aria-hidden="true" />
            )}
            <span className="text-[11px] lg:text-[13px] font-medium leading-tight truncate">
              {signingOut ? 'Signing out…' : 'Sign out'}
            </span>
          </button>
        </div>
      </nav>

      {/* Mobile Bottom Navigation Bar (<= 15% height, 44px+ touch targets) */}
      {!hideMobileBar && (
        <nav
          aria-label="Mobile Navigation"
          className="md:hidden fixed bottom-0 left-0 right-0 z-30 border-t border-[var(--border-hairline)] bg-[var(--bg-workspace)]/95 backdrop-blur-md pb-[env(safe-area-inset-bottom)]"
        >
          <div className={`grid ${isAdmin ? 'grid-cols-5' : 'grid-cols-4'} h-16`}>
            {navItems.map((item) => {
                const Icon = item.icon;
                const isActive = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onSelectTab(item.id)}
                    aria-label={item.label}
                    aria-current={isActive ? 'page' : undefined}
                    className={`relative flex flex-col items-center justify-center min-h-[44px] transition-colors ${
                      isActive
                        ? 'text-[var(--accent-primary)]'
                        : 'text-[var(--text-secondary)]'
                    }`}
                  >
                    <div className="relative">
                      <Icon className="w-5 h-5" aria-hidden="true" />
                      {typeof item.badge === 'number' && item.badge > 0 && (
                        <span className="absolute -top-1.5 -right-2.5 min-w-[16px] h-4 px-1 rounded-full bg-[var(--accent-primary)] text-white text-[10px] font-semibold font-mono-tabular flex items-center justify-center">
                          {item.badge > 99 ? '99+' : item.badge}
                        </span>
                      )}
                    </div>
                    <span className="text-[11px] font-medium mt-1 leading-none">
                      {item.shortLabel ?? item.label}
                    </span>
                  </button>
                );
              })}
          </div>
        </nav>
      )}
    </>
  );
}
