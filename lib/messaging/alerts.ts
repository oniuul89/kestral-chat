import type { MessageType } from '@/types/messaging';

export const DEFAULT_APP_TITLE = 'Kestrel — Real-Time Messaging';

const SAMPLE_RATE = 22050;

function writeAscii(view: DataView, offset: number, text: string): void {
  for (let i = 0; i < text.length; i += 1) {
    view.setUint8(offset + i, text.charCodeAt(i));
  }
}

/**
 * Encodes float mono samples (-1..1) into a standard 16-bit PCM WAV byte array.
 * Used for zero-dependency, offline-safe, background-tab-safe HTMLAudioElement playback.
 */
export function encodeMonoPcm16Wav(samples: Float32Array, sampleRate = SAMPLE_RATE): Uint8Array {
  const numSamples = samples.length;
  const dataSize = numSamples * 2;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  writeAscii(view, 0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeAscii(view, 8, 'WAVE');
  writeAscii(view, 12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, 1, true); // Mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true); // Byte rate
  view.setUint16(32, 2, true); // Block align
  view.setUint16(34, 16, true); // Bits per sample
  writeAscii(view, 36, 'data');
  view.setUint32(40, dataSize, true);

  let offset = 44;
  for (let i = 0; i < numSamples; i += 1) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    const int16 = clamped < 0 ? Math.round(clamped * 32768) : Math.round(clamped * 32767);
    view.setInt16(offset, int16, true);
    offset += 2;
  }

  return new Uint8Array(buffer);
}

/**
 * Synthesizes a clear, pleasant, unmistakable 2.6-second looping phone ringtone.
 * Double harmonic chime burst followed by a natural pause so it loops seamlessly.
 */
export function generateRingtoneWavBytes(): Uint8Array {
  const durationSec = 2.6;
  const totalSamples = Math.floor(SAMPLE_RATE * durationSec);
  const samples = new Float32Array(totalSamples);

  const notes = [
    { start: 0.0, end: 0.24, f1: 659.25, f2: 880.0 }, // E5 + A5
    { start: 0.26, end: 0.56, f1: 783.99, f2: 1046.5 }, // G5 + C6
    { start: 0.72, end: 0.96, f1: 659.25, f2: 880.0 }, // E5 + A5
    { start: 0.98, end: 1.32, f1: 783.99, f2: 1046.5 }, // G5 + C6
  ];

  for (const n of notes) {
    const startIdx = Math.floor(n.start * SAMPLE_RATE);
    const endIdx = Math.min(totalSamples, Math.floor(n.end * SAMPLE_RATE));
    const len = endIdx - startIdx;
    const attack = Math.max(1, Math.floor(0.015 * SAMPLE_RATE));
    const release = Math.max(1, Math.floor(0.06 * SAMPLE_RATE));

    for (let i = startIdx; i < endIdx; i += 1) {
      const local = i - startIdx;
      const t = local / SAMPLE_RATE;
      let env = 1;
      if (local < attack) {
        env = local / attack;
      } else if (len - local < release) {
        env = Math.max(0, (len - local) / release);
      }
      // Slight gentle tremolo for classic phone ring clarity
      const tremolo = 0.88 + 0.12 * Math.sin(2 * Math.PI * 16 * t);
      const wave =
        0.52 * Math.sin(2 * Math.PI * n.f1 * t) +
        0.34 * Math.sin(2 * Math.PI * n.f2 * t) +
        0.14 * Math.sin(2 * Math.PI * (n.f1 * 2) * t);
      samples[i] = Math.max(-0.95, Math.min(0.95, samples[i] + wave * env * tremolo * 0.55));
    }
  }

  return encodeMonoPcm16Wav(samples, SAMPLE_RATE);
}

/**
 * Synthesizes a subtle 2.8-second outgoing call ringback pulse.
 */
export function generateRingbackWavBytes(): Uint8Array {
  const durationSec = 2.8;
  const totalSamples = Math.floor(SAMPLE_RATE * durationSec);
  const samples = new Float32Array(totalSamples);
  const endIdx = Math.floor(0.9 * SAMPLE_RATE);
  const attack = Math.floor(0.03 * SAMPLE_RATE);
  const release = Math.floor(0.08 * SAMPLE_RATE);

  for (let i = 0; i < endIdx; i += 1) {
    const t = i / SAMPLE_RATE;
    let env = 1;
    if (i < attack) env = i / attack;
    else if (endIdx - i < release) env = Math.max(0, (endIdx - i) / release);
    const wave =
      0.5 * Math.sin(2 * Math.PI * 440 * t) +
      0.5 * Math.sin(2 * Math.PI * 480 * t);
    samples[i] = wave * env * 0.25;
  }

  return encodeMonoPcm16Wav(samples, SAMPLE_RATE);
}

/**
 * Synthesizes a crisp 0.28-second two-note message notification chime.
 */
export function generateMessageChimeWavBytes(): Uint8Array {
  const durationSec = 0.28;
  const totalSamples = Math.floor(SAMPLE_RATE * durationSec);
  const samples = new Float32Array(totalSamples);

  const tones = [
    { start: 0.0, end: 0.11, freq: 659.25 }, // E5
    { start: 0.09, end: 0.27, freq: 987.77 }, // B5
  ];

  for (const tone of tones) {
    const startIdx = Math.floor(tone.start * SAMPLE_RATE);
    const endIdx = Math.min(totalSamples, Math.floor(tone.end * SAMPLE_RATE));
    const attack = Math.max(1, Math.floor(0.008 * SAMPLE_RATE));
    for (let i = startIdx; i < endIdx; i += 1) {
      const local = i - startIdx;
      const t = local / SAMPLE_RATE;
      const attackEnv = local < attack ? local / attack : 1;
      const decayEnv = Math.exp(-t * 14);
      const wave =
        0.75 * Math.sin(2 * Math.PI * tone.freq * t) +
        0.25 * Math.sin(2 * Math.PI * tone.freq * 2 * t);
      samples[i] = Math.max(-0.95, Math.min(0.95, samples[i] + wave * attackEnv * decayEnv * 0.5));
    }
  }

  return encodeMonoPcm16Wav(samples, SAMPLE_RATE);
}

/**
 * Synthesizes a distinct, bright 0.56-second crystalline mention alert
 * (ascending A5 -> C#6 -> E6 -> A6 bell arpeggio) so tagged group messages
 * sound unmistakably different from regular messages.
 */
export function generateMentionChimeWavBytes(): Uint8Array {
  const durationSec = 0.56;
  const totalSamples = Math.floor(SAMPLE_RATE * durationSec);
  const samples = new Float32Array(totalSamples);

  const notes = [
    { start: 0.0, end: 0.14, freq: 880.0 }, // A5
    { start: 0.085, end: 0.24, freq: 1108.73 }, // C#6
    { start: 0.17, end: 0.34, freq: 1318.51 }, // E6
    { start: 0.255, end: 0.55, freq: 1760.0 }, // A6 sparkle finish
  ];

  for (const note of notes) {
    const startIdx = Math.floor(note.start * SAMPLE_RATE);
    const endIdx = Math.min(totalSamples, Math.floor(note.end * SAMPLE_RATE));
    const attack = Math.max(1, Math.floor(0.006 * SAMPLE_RATE));
    for (let i = startIdx; i < endIdx; i += 1) {
      const local = i - startIdx;
      const t = local / SAMPLE_RATE;
      const attackEnv = local < attack ? local / attack : 1;
      const decayEnv = Math.exp(-t * 10.5);
      const wave =
        0.65 * Math.sin(2 * Math.PI * note.freq * t) +
        0.25 * Math.sin(2 * Math.PI * note.freq * 2 * t) +
        0.1 * Math.sin(2 * Math.PI * note.freq * 3 * t);
      samples[i] = Math.max(-0.95, Math.min(0.95, samples[i] + wave * attackEnv * decayEnv * 0.55));
    }
  }

  return encodeMonoPcm16Wav(samples, SAMPLE_RATE);
}

/**
 * Synthesizes a recognizable 1.65-second telecom line-busy tone
 * (three crisp 480Hz + 620Hz dual-tone pulses).
 */
export function generateBusyToneWavBytes(): Uint8Array {
  const durationSec = 1.65;
  const totalSamples = Math.floor(SAMPLE_RATE * durationSec);
  const samples = new Float32Array(totalSamples);
  const pulses = [
    { start: 0.0, end: 0.35 },
    { start: 0.6, end: 0.95 },
    { start: 1.2, end: 1.55 },
  ];
  const fadeSamples = Math.floor(0.015 * SAMPLE_RATE);

  for (const pulse of pulses) {
    const startIdx = Math.floor(pulse.start * SAMPLE_RATE);
    const endIdx = Math.min(totalSamples, Math.floor(pulse.end * SAMPLE_RATE));
    for (let i = startIdx; i < endIdx; i += 1) {
      const local = i - startIdx;
      const rem = endIdx - i;
      const t = i / SAMPLE_RATE;
      let env = 1;
      if (local < fadeSamples) env = local / fadeSamples;
      else if (rem < fadeSamples) env = rem / fadeSamples;
      const wave =
        0.5 * Math.sin(2 * Math.PI * 480 * t) +
        0.5 * Math.sin(2 * Math.PI * 620 * t);
      samples[i] = wave * env * 0.28;
    }
  }

  return encodeMonoPcm16Wav(samples, SAMPLE_RATE);
}

export function formatMessageNotificationBody(params: {
  messageType: MessageType;
  body: string;
  showPreview: boolean;
}): string {
  if (!params.showPreview) {
    return 'New message on Kestrel';
  }
  const trimmed = params.body.trim();
  if (trimmed) {
    return trimmed.length > 140 ? `${trimmed.slice(0, 137)}…` : trimmed;
  }
  switch (params.messageType) {
    case 'image':
      return 'Sent a photo';
    case 'audio':
      return 'Sent a voice message';
    case 'file':
      return 'Sent a file attachment';
    default:
      return 'Sent a new message';
  }
}

export function shouldShowBackgroundNotification(params: {
  isTabVisible: boolean;
  isWindowFocused: boolean;
  isActiveConversation: boolean;
  isMuted: boolean;
}): boolean {
  if (params.isMuted) return false;
  // Notify whenever user is in another tab or focused on another app window
  if (!params.isTabVisible || !params.isWindowFocused) return true;
  // Also allow in-app/sound alert when user is viewing a different chat
  return !params.isActiveConversation;
}

export function buildTabAlertTitle(params: {
  baseTitle?: string;
  incomingCallName?: string | null;
  backgroundUnreadCount?: number;
  latestSenderName?: string | null;
  flashOn?: boolean;
}): string {
  const base = params.baseTitle ?? DEFAULT_APP_TITLE;
  if (params.incomingCallName) {
    return params.flashOn === false
      ? `Incoming call… — Kestrel`
      : `Incoming call from ${params.incomingCallName} — Kestrel`;
  }
  const count = params.backgroundUnreadCount ?? 0;
  if (count > 0) {
    if (params.latestSenderName && count === 1) {
      return `(1) ${params.latestSenderName} — Kestrel`;
    }
    return `(${count}) New messages — Kestrel`;
  }
  return base;
}

export type NotificationEnvStatus =
  | 'granted'
  | 'prompt'
  | 'denied'
  | 'iframe-restricted'
  | 'unsupported';

export function classifyNotificationEnvironment(params: {
  hasNotificationApi: boolean;
  permission: NotificationPermission | 'unsupported';
  isEmbeddedIframe: boolean;
}): NotificationEnvStatus {
  if (!params.hasNotificationApi || params.permission === 'unsupported') {
    return 'unsupported';
  }
  if (params.permission === 'granted') {
    return 'granted';
  }
  if (params.isEmbeddedIframe) {
    return 'iframe-restricted';
  }
  if (params.permission === 'denied') {
    return 'denied';
  }
  return 'prompt';
}

export function isRunningInIframe(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

export function getNotificationEnvStatus(): NotificationEnvStatus {
  if (typeof window === 'undefined') return 'unsupported';
  const hasApi = 'Notification' in window;
  const permission: NotificationPermission | 'unsupported' = hasApi
    ? Notification.permission
    : 'unsupported';
  return classifyNotificationEnvironment({
    hasNotificationApi: hasApi,
    permission,
    isEmbeddedIframe: isRunningInIframe(),
  });
}

export type HostEnvironmentKind = 'dev-preview' | 'shared-preview' | 'public-domain';

export function classifyHostEnvironment(hostname: string): HostEnvironmentKind {
  const host = hostname.trim().toLowerCase();
  if (!host || host === 'localhost' || host === '127.0.0.1' || host === '0.0.0.0') {
    return 'dev-preview';
  }
  if (host.startsWith('ais-dev-') && host.endsWith('.run.app')) {
    return 'dev-preview';
  }
  if (host.startsWith('ais-pre-') && host.endsWith('.run.app')) {
    return 'shared-preview';
  }
  return 'public-domain';
}

// ---------------------------------------------------------------------------
// Browser-side pre-unlocked audio & desktop notification engine
// ---------------------------------------------------------------------------

let sharedAudioCtx: AudioContext | null = null;
let incomingRingUrl: string | null = null;
let ringbackUrl: string | null = null;
let messageChimeUrl: string | null = null;
let mentionChimeUrl: string | null = null;
let busyToneUrl: string | null = null;
let unlockedRingAudio: HTMLAudioElement | null = null;
let unlockedChimeAudio: HTMLAudioElement | null = null;
let unlockedMentionAudio: HTMLAudioElement | null = null;
let audioUnlockInstalled = false;
let audioUnlocked = false;

function getOrCreateBlobUrl(
  kind: 'incoming' | 'ringback' | 'chime' | 'mention' | 'busy'
): string | null {
  if (typeof window === 'undefined' || typeof Blob === 'undefined' || typeof URL === 'undefined') {
    return null;
  }
  if (kind === 'incoming') {
    if (!incomingRingUrl) {
      const bytes = generateRingtoneWavBytes();
      const buf = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
      incomingRingUrl = URL.createObjectURL(new Blob([buf], { type: 'audio/wav' }));
    }
    return incomingRingUrl;
  }
  if (kind === 'ringback') {
    if (!ringbackUrl) {
      const bytes = generateRingbackWavBytes();
      const buf = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
      ringbackUrl = URL.createObjectURL(new Blob([buf], { type: 'audio/wav' }));
    }
    return ringbackUrl;
  }
  if (kind === 'busy') {
    if (!busyToneUrl) {
      const bytes = generateBusyToneWavBytes();
      const buf = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
      busyToneUrl = URL.createObjectURL(new Blob([buf], { type: 'audio/wav' }));
    }
    return busyToneUrl;
  }
  if (kind === 'mention') {
    if (!mentionChimeUrl) {
      const bytes = generateMentionChimeWavBytes();
      const buf = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
      mentionChimeUrl = URL.createObjectURL(new Blob([buf], { type: 'audio/wav' }));
    }
    return mentionChimeUrl;
  }
  if (!messageChimeUrl) {
    const bytes = generateMessageChimeWavBytes();
    const buf = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
    messageChimeUrl = URL.createObjectURL(new Blob([buf], { type: 'audio/wav' }));
  }
  return messageChimeUrl;
}

function getSharedAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (sharedAudioCtx && sharedAudioCtx.state !== 'closed') return sharedAudioCtx;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;
  try {
    sharedAudioCtx = new AudioCtx();
    return sharedAudioCtx;
  } catch {
    return null;
  }
}

/**
 * Unlocks Web Audio and HTMLAudioElement playback inside a user gesture so
 * ringtones and message chimes continue working reliably after switching tabs.
 */
export function unlockAlertAudio(): void {
  if (typeof window === 'undefined') return;

  const ctx = getSharedAudioContext();
  if (ctx && ctx.state === 'suspended') {
    void ctx.resume().catch(() => undefined);
  }

  if (audioUnlocked) return;
  audioUnlocked = true;

  try {
    const ringSrc = getOrCreateBlobUrl('incoming');
    if (ringSrc && !unlockedRingAudio) {
      const el = new Audio(ringSrc);
      el.preload = 'auto';
      el.loop = true;
      el.muted = true;
      unlockedRingAudio = el;
      const p = el.play();
      if (p) {
        p.then(() => {
          el.pause();
          el.currentTime = 0;
          el.muted = false;
        }).catch(() => {
          el.muted = false;
          audioUnlocked = false;
        });
      }
    }

    const chimeSrc = getOrCreateBlobUrl('chime');
    if (chimeSrc && !unlockedChimeAudio) {
      const el = new Audio(chimeSrc);
      el.preload = 'auto';
      el.muted = true;
      unlockedChimeAudio = el;
      const p = el.play();
      if (p) {
        p.then(() => {
          el.pause();
          el.currentTime = 0;
          el.muted = false;
        }).catch(() => {
          el.muted = false;
          audioUnlocked = false;
        });
      }
    }

    const mentionSrc = getOrCreateBlobUrl('mention');
    if (mentionSrc && !unlockedMentionAudio) {
      const el = new Audio(mentionSrc);
      el.preload = 'auto';
      el.muted = true;
      unlockedMentionAudio = el;
      const p = el.play();
      if (p) {
        p.then(() => {
          el.pause();
          el.currentTime = 0;
          el.muted = false;
        }).catch(() => {
          el.muted = false;
          audioUnlocked = false;
        });
      }
    }
  } catch {
    audioUnlocked = false;
  }
}

export function installAudioUnlockListeners(): () => void {
  if (typeof window === 'undefined' || audioUnlockInstalled) {
    return () => undefined;
  }
  audioUnlockInstalled = true;

  const onGesture = () => {
    unlockAlertAudio();
    if (audioUnlocked) {
      window.removeEventListener('pointerdown', onGesture);
      window.removeEventListener('keydown', onGesture);
      window.removeEventListener('touchstart', onGesture);
    }
  };

  window.addEventListener('pointerdown', onGesture, { passive: true });
  window.addEventListener('keydown', onGesture, { passive: true });
  window.addEventListener('touchstart', onGesture, { passive: true });

  return () => {
    audioUnlockInstalled = false;
    window.removeEventListener('pointerdown', onGesture);
    window.removeEventListener('keydown', onGesture);
    window.removeEventListener('touchstart', onGesture);
  };
}

function playChimeViaWebAudio(): void {
  const ctx = getSharedAudioContext();
  if (!ctx) return;
  if (ctx.state === 'suspended') {
    void ctx.resume().catch(() => undefined);
  }
  try {
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(659.25, now);
    osc.frequency.setValueAtTime(987.77, now + 0.09);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.12, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.27);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.28);
  } catch {
    // Ignore audio context errors
  }
}

export function playMessageAlertSound(): void {
  if (typeof window === 'undefined') return;
  const chimeSrc = getOrCreateBlobUrl('chime');
  if (chimeSrc) {
    const el = unlockedChimeAudio ?? new Audio(chimeSrc);
    el.muted = false;
    el.volume = 0.7;
    el.currentTime = 0;
    const playPromise = el.play();
    if (playPromise) {
      playPromise.catch(() => {
        playChimeViaWebAudio();
      });
      return;
    }
  }
  playChimeViaWebAudio();
}

function playMentionChimeViaWebAudio(): void {
  const ctx = getSharedAudioContext();
  if (!ctx) return;
  if (ctx.state === 'suspended') {
    void ctx.resume().catch(() => undefined);
  }
  try {
    const base = ctx.currentTime;
    const steps = [
      { offset: 0.0, freq: 880.0, dur: 0.14 },
      { offset: 0.085, freq: 1108.73, dur: 0.15 },
      { offset: 0.17, freq: 1318.51, dur: 0.17 },
      { offset: 0.255, freq: 1760.0, dur: 0.28 },
    ];
    for (const step of steps) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(step.freq, base + step.offset);
      gain.gain.setValueAtTime(0.0001, base + step.offset);
      gain.gain.exponentialRampToValueAtTime(0.15, base + step.offset + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, base + step.offset + step.dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(base + step.offset);
      osc.stop(base + step.offset + step.dur + 0.01);
    }
  } catch {
    // Ignore audio context errors
  }
}

/**
 * Plays a distinct crystalline ascending bell arpeggio when the user is
 * explicitly tagged (`@username` or `@everyone`) in a group message.
 */
export function playMentionAlertSound(): void {
  if (typeof window === 'undefined') return;
  const mentionSrc = getOrCreateBlobUrl('mention');
  if (mentionSrc) {
    const el = unlockedMentionAudio ?? new Audio(mentionSrc);
    el.muted = false;
    el.volume = 0.85;
    el.currentTime = 0;
    const playPromise = el.play();
    if (playPromise) {
      playPromise.catch(() => {
        playMentionChimeViaWebAudio();
      });
      return;
    }
  }
  playMentionChimeViaWebAudio();
}

/**
 * Starts a continuous, background-tab-safe looping ringtone (incoming) or
 * soft ringback pulse (outgoing). Returns a cleanup stop() function.
 */
export function startCallRingtone(direction: 'incoming' | 'outgoing'): () => void {
  if (typeof window === 'undefined') return () => undefined;

  let stopped = false;
  let activeAudio: HTMLAudioElement | null = null;
  let fallbackInterval: ReturnType<typeof setInterval> | null = null;

  const startWebAudioFallback = () => {
    if (stopped || fallbackInterval) return;
    const playBurst = () => {
      if (stopped) return;
      const ctx = getSharedAudioContext();
      if (!ctx) return;
      if (ctx.state === 'suspended') {
        void ctx.resume().catch(() => undefined);
      }
      try {
        const now = ctx.currentTime;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        if (direction === 'outgoing') {
          osc.frequency.setValueAtTime(440, now);
          gain.gain.setValueAtTime(0.0001, now);
          gain.gain.exponentialRampToValueAtTime(0.045, now + 0.04);
          gain.gain.setValueAtTime(0.045, now + 0.75);
          gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.88);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(now);
          osc.stop(now + 0.9);
        } else {
          osc.frequency.setValueAtTime(659.25, now);
          osc.frequency.setValueAtTime(880, now + 0.25);
          osc.frequency.setValueAtTime(659.25, now + 0.72);
          osc.frequency.setValueAtTime(880, now + 0.98);
          gain.gain.setValueAtTime(0.0001, now);
          gain.gain.exponentialRampToValueAtTime(0.14, now + 0.03);
          gain.gain.setValueAtTime(0.14, now + 1.2);
          gain.gain.exponentialRampToValueAtTime(0.0001, now + 1.35);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(now);
          osc.stop(now + 1.38);
        }
      } catch {
        // Ignore
      }
    };
    playBurst();
    fallbackInterval = setInterval(playBurst, direction === 'outgoing' ? 2800 : 2500);
  };

  const src = getOrCreateBlobUrl(direction === 'incoming' ? 'incoming' : 'ringback');
  if (src) {
    if (direction === 'incoming' && unlockedRingAudio) {
      activeAudio = unlockedRingAudio;
      if (activeAudio.src !== src) {
        activeAudio.src = src;
      }
    } else {
      activeAudio = new Audio(src);
    }
    activeAudio.loop = true;
    activeAudio.muted = false;
    activeAudio.volume = direction === 'incoming' ? 0.9 : 0.35;
    activeAudio.currentTime = 0;

    const p = activeAudio.play();
    if (p) {
      p.catch(() => {
        if (!stopped) {
          startWebAudioFallback();
        }
      });
    }
  } else {
    startWebAudioFallback();
  }

  return () => {
    stopped = true;
    if (fallbackInterval) {
      clearInterval(fallbackInterval);
      fallbackInterval = null;
    }
    if (activeAudio) {
      try {
        activeAudio.pause();
        activeAudio.currentTime = 0;
      } catch {
        // Ignore
      }
    }
  };
}

/**
 * Plays a short 3-pulse telecom busy tone when the callee is already on another call.
 */
export function playCallBusyTone(): () => void {
  if (typeof window === 'undefined') return () => undefined;

  let activeAudio: HTMLAudioElement | null = null;
  const src = getOrCreateBlobUrl('busy');
  if (src) {
    activeAudio = new Audio(src);
    activeAudio.muted = false;
    activeAudio.volume = 0.55;
    activeAudio.currentTime = 0;
    const p = activeAudio.play();
    if (p) {
      p.catch(() => {
        const ctx = getSharedAudioContext();
        if (!ctx) return;
        if (ctx.state === 'suspended') {
          void ctx.resume().catch(() => undefined);
        }
        try {
          const base = ctx.currentTime;
          for (const offset of [0, 0.55, 1.1]) {
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            osc.type = 'sine';
            osc.frequency.setValueAtTime(480, base + offset);
            gain.gain.setValueAtTime(0.08, base + offset);
            gain.gain.setValueAtTime(0.0001, base + offset + 0.32);
            osc.connect(gain);
            gain.connect(ctx.destination);
            osc.start(base + offset);
            osc.stop(base + offset + 0.34);
          }
        } catch {
          // Ignore
        }
      });
    }
  }

  return () => {
    if (activeAudio) {
      try {
        activeAudio.pause();
        activeAudio.currentTime = 0;
      } catch {
        // Ignore
      }
    }
  };
}

export interface DesktopNotificationOptions {
  title: string;
  body: string;
  tag?: string;
  requireInteraction?: boolean;
  renotify?: boolean;
  silent?: boolean;
  conversationId?: string;
  kind?: 'message' | 'call';
  onFocus?: () => void;
}

export async function closeDesktopNotificationsByTag(tag: string): Promise<void> {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return;
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    if (!reg) return;
    const list = await reg.getNotifications({ tag });
    for (const n of list) {
      n.close();
    }
  } catch {
    // Ignore
  }
}

/**
 * Displays a native OS/browser notification via Service Worker when available
 * (works on desktop Chrome, Firefox, Edge, Android Chrome, and installed PWAs),
 * falling back seamlessly to window.Notification.
 */
export function showDesktopNotification(
  options: DesktopNotificationOptions
): () => void {
  if (
    typeof window === 'undefined' ||
    !('Notification' in window) ||
    Notification.permission !== 'granted'
  ) {
    return () => undefined;
  }

  let directNotif: Notification | null = null;
  let closed = false;

  const notifOptions: NotificationOptions & { renotify?: boolean; vibrate?: number[] } = {
    body: options.body,
    icon: '/pwa-192x192.png',
    badge: '/pwa-192x192.png',
    tag: options.tag,
    requireInteraction: options.requireInteraction ?? false,
    silent: options.silent ?? false,
    data: {
      conversationId: options.conversationId ?? null,
      kind: options.kind ?? 'message',
    },
  };
  if (options.renotify && options.tag) {
    notifOptions.renotify = true;
  }
  if (options.kind === 'call') {
    notifOptions.vibrate = [250, 120, 250, 120, 250];
  }

  const showFallback = () => {
    if (closed) return;
    try {
      directNotif = new Notification(options.title, notifOptions);
      directNotif.onclick = () => {
        try {
          window.focus();
        } catch {
          // Ignore
        }
        options.onFocus?.();
        directNotif?.close();
      };
    } catch {
      // Some mobile WebViews only support ServiceWorkerRegistration.showNotification
    }
  };

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker
      .getRegistration()
      .then((reg) => {
        if (closed) return;
        if (reg && typeof reg.showNotification === 'function') {
          return reg.showNotification(options.title, notifOptions).catch(() => {
            showFallback();
          });
        }
        showFallback();
      })
      .catch(() => {
        showFallback();
      });
  } else {
    showFallback();
  }

  return () => {
    closed = true;
    try {
      directNotif?.close();
    } catch {
      // Ignore
    }
    if (options.tag) {
      void closeDesktopNotificationsByTag(options.tag);
    }
  };
}

export interface ConversationMessageAlertInput {
  initialSyncDone: boolean;
  previousMessageId: string | undefined;
  currentMessageId: string;
  senderId: string;
  currentUserId: string;
  messageCreatedAtIso?: string | null;
  sessionStartedAtMs: number;
  freshWindowMs?: number;
}

/**
 * Determines whether a conversation's latest message snapshot represents a genuinely new
 * real-time incoming message rather than an existing conversation hydrating asynchronously
 * during page load/refresh.
 */
export function shouldTreatConversationMessageAsNewAlert(
  input: ConversationMessageAlertInput
): boolean {
  if (!input.currentMessageId || input.senderId === input.currentUserId) {
    return false;
  }
  if (!input.initialSyncDone) {
    return false;
  }
  if (input.previousMessageId !== undefined) {
    return input.previousMessageId !== input.currentMessageId;
  }
  if (!input.messageCreatedAtIso) {
    return false;
  }
  const msgMs = Date.parse(input.messageCreatedAtIso);
  if (!Number.isFinite(msgMs)) {
    return false;
  }
  const skewGraceMs = input.freshWindowMs ?? 5000;
  return msgMs >= input.sessionStartedAtMs - skewGraceMs;
}

