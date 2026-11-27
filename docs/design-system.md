# Kestrel Design System

## 1. Visual Thesis & Brand Identity

**Kestrel** is designed around calm, legible, high-craft precision. Inspired by Swiss typographic clarity and modern native communication tools, every surface avoids visual noise: no decorative neon glows, no pill-badge clutter, and no nested card-in-card borders.

- **Brand Mark**: Geometric folded swift wing (`public/icon.svg` & `KestrelLogo`), conveying speed and quiet reliability.
- **Themes**: Light Mode (default) and Dark Mode, each independently calibrated for contrast ($\ge 4.5:1$ normal text, $\ge 3:1$ non-text UI) rather than inverted colors.

## 2. Color Tokens (`60-30-10` Discipline)

### Light Mode (Default)
| Token | Hex | Role |
| :--- | :--- | :--- |
| `--bg-canvas` | `#F7F8FA` | Navigation rail & conversation sidebar backdrop (60%) |
| `--bg-workspace` | `#FFFFFF` | Main chat canvas & primary reading field |
| `--bg-surface` | `#F1F3F6` | Hover rows, composer field, secondary controls (30%) |
| `--bg-elevated` | `#FFFFFF` | Modals, popovers, incoming message bubbles |
| `--border-hairline` | `#E4E8EF` | 1px panel dividers & incoming bubble edge |
| `--text-primary` | `#0F172A` | Primary body copy, titles, incoming message text |
| `--text-secondary` | `#475569` | Last message previews, subheadings |
| `--text-muted` | `#64748B` | Metadata, timestamps, date separators |
| `--accent-primary` | `#1D4ED8` | Primary CTAs, active tabs, outgoing bubble background (10%) |
| `--accent-primary-hover` | `#1E40AF` | Hover state for primary controls |
| `--accent-soft` | `#EFF6FF` | Selected conversation row tint |
| `--status-online` | `#059669` | Real-time connected presence & read checkmarks |
| `--status-warning` | `#D97706` | Reconnecting / muted state |
| `--status-danger` | `#DC2626` | Destructive actions, failed delivery, block/report |

### Dark Mode (Art-Directed Obsidian Slate)
| Token | Hex | Role |
| :--- | :--- | :--- |
| `--bg-canvas` | `#0B0F17` | Rail & sidebar backdrop |
| `--bg-workspace` | `#0F1520` | Main chat canvas |
| `--bg-surface` | `#161E2E` | Incoming message bubbles, composer input, hover states |
| `--bg-elevated` | `#1C2638` | Modals, menus, info drawer |
| `--border-hairline` | `#233044` | Subtle panel & bubble separation |
| `--text-primary` | `#F1F5F9` | Primary text (subtle tracking compensation) |
| `--text-secondary` | `#94A3B8` | Previews & secondary labels |
| `--text-muted` | `#64748B` | Timestamps & dividers |
| `--accent-primary` | `#2563EB` | Outgoing bubble & primary CTA |
| `--accent-soft` | `#172554` | Selected conversation row tint |
| `--status-online` | `#10B981` | Active presence & read indicator |

## 3. Typography (`2+1` System)

- **Display / Headings**: `Bricolage Grotesque` (600, 700) — auth headings, conversation headers, modal titles.
- **Body / UI / Prose**: `Plus Jakarta Sans` (400, 500, 600, 700) — message prose (`14.5px` / `1.5`), previews (`13px`), labels (`13px`).
- **Telemetry / Timestamps**: `JetBrains Mono` (`tabular-nums`) — message timestamps (`11px`), call timers, file sizes, unread counts.

## 4. Spatial & Component Proportions

- **Desktop Navigation Rail**: `68px` wide.
- **Conversation Sidebar**: `340px` wide (`lg`+) / `300px` (`md`).
- **Info Drawer**: `320px` contextual panel.
- **Message Measure**: `max-w-[68ch]` (68 characters max) with `16px` (`rounded-2xl`) outer corners and `4px` grouped inner corners for consecutive same-sender messages.
- **Touch Targets**: Minimum `44px × 44px` on mobile controls; bottom mobile navigation bar constrained below `15%` viewport height (`64px + safe-area`).

## 5. Motion Language

Using `motion/react` (`MotionConfig reducedMotion="user"`):
- **Micro-interactions** (reactions, hover action bar, send button): `140ms`, crisp spring (`stiffness: 480, damping: 32`).
- **Message arrival**: `180ms` subtle opacity + `8px` Y translate.
- **Drawers & Modals**: `240ms`, ease `[0.16, 1, 0.3, 1]`.
- **Typing indicator**: Lightweight opacity pulse respecting `prefers-reduced-motion`.
