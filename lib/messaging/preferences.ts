export type AccentPresetId =
  | 'cobalt'
  | 'emerald'
  | 'violet'
  | 'amber'
  | 'rose'
  | 'slate';

export type ChatTextScale = 'small' | 'default' | 'large';
export type ChatDensity = 'cozy' | 'compact';
export type BubbleStyle = 'rounded' | 'crisp';
export type SendKeyBehavior = 'enter' | 'mod-enter';

export interface WorkspacePreferences {
  accent: AccentPresetId;
  chatScale: ChatTextScale;
  density: ChatDensity;
  bubbleStyle: BubbleStyle;
  sendKey: SendKeyBehavior;
  showTypingToOthers: boolean;
}

export interface AccentPalette {
  id: AccentPresetId;
  label: string;
  swatch: string;
  light: {
    primary: string;
    hover: string;
    soft: string;
  };
  dark: {
    primary: string;
    hover: string;
    soft: string;
  };
}

export const ACCENT_PALETTES: readonly AccentPalette[] = [
  {
    id: 'cobalt',
    label: 'Cobalt',
    swatch: '#1D4ED8',
    light: { primary: '#1D4ED8', hover: '#1E40AF', soft: '#EFF6FF' },
    dark: { primary: '#2563EB', hover: '#1D4ED8', soft: '#172554' },
  },
  {
    id: 'emerald',
    label: 'Emerald',
    swatch: '#047857',
    light: { primary: '#047857', hover: '#065F46', soft: '#ECFDF5' },
    dark: { primary: '#059669', hover: '#047857', soft: '#064E3B' },
  },
  {
    id: 'violet',
    label: 'Indigo',
    swatch: '#6D28D9',
    light: { primary: '#6D28D9', hover: '#5B21B6', soft: '#F5F3FF' },
    dark: { primary: '#7C3AED', hover: '#6D28D9', soft: '#2E1065' },
  },
  {
    id: 'amber',
    label: 'Amber',
    swatch: '#B45309',
    light: { primary: '#B45309', hover: '#92400E', soft: '#FFFBEB' },
    dark: { primary: '#D97706', hover: '#B45309', soft: '#451A03' },
  },
  {
    id: 'rose',
    label: 'Crimson',
    swatch: '#BE123C',
    light: { primary: '#BE123C', hover: '#9F1239', soft: '#FFF1F2' },
    dark: { primary: '#E11D48', hover: '#BE123C', soft: '#4C0519' },
  },
  {
    id: 'slate',
    label: 'Graphite',
    swatch: '#334155',
    light: { primary: '#334155', hover: '#1E293B', soft: '#F1F5F9' },
    dark: { primary: '#475569', hover: '#334155', soft: '#1E293B' },
  },
] as const;

export const DEFAULT_WORKSPACE_PREFS: WorkspacePreferences = {
  accent: 'cobalt',
  chatScale: 'default',
  density: 'cozy',
  bubbleStyle: 'rounded',
  sendKey: 'enter',
  showTypingToOthers: true,
};

const VALID_ACCENTS = new Set<string>(ACCENT_PALETTES.map((p) => p.id));
const VALID_SCALES = new Set<string>(['small', 'default', 'large']);
const VALID_DENSITIES = new Set<string>(['cozy', 'compact']);
const VALID_BUBBLES = new Set<string>(['rounded', 'crisp']);
const VALID_SEND_KEYS = new Set<string>(['enter', 'mod-enter']);

export function parseWorkspacePreferences(raw: string | null | undefined): WorkspacePreferences {
  if (!raw) return DEFAULT_WORKSPACE_PREFS;
  try {
    const parsed = JSON.parse(raw) as Partial<Record<keyof WorkspacePreferences, unknown>>;
    if (!parsed || typeof parsed !== 'object') return DEFAULT_WORKSPACE_PREFS;
    return {
      accent:
        typeof parsed.accent === 'string' && VALID_ACCENTS.has(parsed.accent)
          ? (parsed.accent as AccentPresetId)
          : DEFAULT_WORKSPACE_PREFS.accent,
      chatScale:
        typeof parsed.chatScale === 'string' && VALID_SCALES.has(parsed.chatScale)
          ? (parsed.chatScale as ChatTextScale)
          : DEFAULT_WORKSPACE_PREFS.chatScale,
      density:
        typeof parsed.density === 'string' && VALID_DENSITIES.has(parsed.density)
          ? (parsed.density as ChatDensity)
          : DEFAULT_WORKSPACE_PREFS.density,
      bubbleStyle:
        typeof parsed.bubbleStyle === 'string' && VALID_BUBBLES.has(parsed.bubbleStyle)
          ? (parsed.bubbleStyle as BubbleStyle)
          : DEFAULT_WORKSPACE_PREFS.bubbleStyle,
      sendKey:
        typeof parsed.sendKey === 'string' && VALID_SEND_KEYS.has(parsed.sendKey)
          ? (parsed.sendKey as SendKeyBehavior)
          : DEFAULT_WORKSPACE_PREFS.sendKey,
      showTypingToOthers:
        typeof parsed.showTypingToOthers === 'boolean'
          ? parsed.showTypingToOthers
          : DEFAULT_WORKSPACE_PREFS.showTypingToOthers,
    };
  } catch {
    return DEFAULT_WORKSPACE_PREFS;
  }
}

export function getAccentPalette(accent: AccentPresetId): AccentPalette {
  return ACCENT_PALETTES.find((p) => p.id === accent) ?? ACCENT_PALETTES[0];
}

export function getChatFontSizePx(scale: ChatTextScale): string {
  switch (scale) {
    case 'small':
      return '13px';
    case 'large':
      return '16px';
    default:
      return '14.5px';
  }
}

export function shouldSubmitComposerOnKeyDown(
  keyEvent: { key: string; shiftKey: boolean; ctrlKey: boolean; metaKey: boolean },
  behavior: SendKeyBehavior
): boolean {
  if (keyEvent.key !== 'Enter') return false;
  if (behavior === 'mod-enter') {
    return keyEvent.ctrlKey || keyEvent.metaKey;
  }
  return !keyEvent.shiftKey;
}

export type SettingsSectionId =
  | 'profile'
  | 'appearance'
  | 'privacy'
  | 'notifications'
  | 'account';

export interface SettingsSectionMeta {
  id: SettingsSectionId;
  label: string;
  summary: string;
  keywords: readonly string[];
}

export const SETTINGS_SECTIONS: readonly SettingsSectionMeta[] = [
  {
    id: 'profile',
    label: 'Profile',
    summary: 'Photo, display name, @username, and bio',
    keywords: ['profile', 'avatar', 'photo', 'crop', 'name', 'username', 'handle', 'bio'],
  },
  {
    id: 'appearance',
    label: 'Appearance',
    summary: 'Theme mode, accent color, text size, and bubble style',
    keywords: ['appearance', 'theme', 'dark', 'light', 'system', 'accent', 'color', 'font', 'size', 'density', 'bubble'],
  },
  {
    id: 'privacy',
    label: 'Privacy Controls',
    summary: 'Online status, last seen, read receipts, and typing visibility',
    keywords: ['privacy', 'online', 'last seen', 'read receipts', 'discoverable', 'search', 'typing'],
  },
  {
    id: 'notifications',
    label: 'Notifications',
    summary: 'Sound chimes, mention alerts, and desktop notifications',
    keywords: ['notifications', 'sound', 'chime', 'mention', 'ringtone', 'browser', 'desktop', 'alerts', 'preview'],
  },
  {
    id: 'account',
    label: 'Account & Session',
    summary: 'Signed-in identity, install app, reset preferences, and sign out',
    keywords: ['account', 'session', 'email', 'install', 'pwa', 'reset', 'sign out', 'logout'],
  },
] as const;

export function filterSettingsSections(query: string): SettingsSectionMeta[] {
  const q = query.trim().toLowerCase();
  if (!q) return [...SETTINGS_SECTIONS];
  return SETTINGS_SECTIONS.filter(
    (section) =>
      section.label.toLowerCase().includes(q) ||
      section.summary.toLowerCase().includes(q) ||
      section.keywords.some((kw) => kw.includes(q))
  );
}
