export type CallLifecycleStatus = 'ringing' | 'connecting' | 'connected' | 'busy' | 'ended';

export interface ActiveCallSnapshot {
  callId: string;
  peerUserId: string;
  direction: 'outgoing' | 'incoming';
  status: CallLifecycleStatus;
}

export type IncomingOfferDecision =
  | 'accept-ring'
  | 'reply-busy'
  | 'ignore-duplicate'
  | 'forward-renegotiate'
  | 'resolve-glare-accept'
  | 'resolve-glare-keep-outgoing';

/**
 * Decides how the local user should react when a new incoming WebRTC `offer`
 * arrives, guaranteeing:
 * - Users already on a call stay undisturbed and automatically send `busy` to new callers.
 * - ICE-restart renegotiation offers for the *same* `callId` are forwarded to the active call.
 * - Simultaneous mutual calls (glare) between the same two peers resolve deterministically.
 */
export function decideIncomingOfferAction(params: {
  currentUserId: string;
  currentCall: ActiveCallSnapshot | null;
  incomingCallId: string;
  incomingFromUserId: string;
  isIceRestart?: boolean;
}): IncomingOfferDecision {
  const { currentUserId, currentCall, incomingCallId, incomingFromUserId, isIceRestart } = params;

  if (!currentCall || currentCall.status === 'ended' || currentCall.status === 'busy') {
    return 'accept-ring';
  }

  if (currentCall.callId === incomingCallId) {
    return isIceRestart ? 'forward-renegotiate' : 'ignore-duplicate';
  }

  // Simultaneous mutual call (glare): User A calls User B while User B calls User A
  if (
    currentCall.peerUserId === incomingFromUserId &&
    currentCall.direction === 'outgoing' &&
    currentCall.status === 'ringing'
  ) {
    // Polite peer (lexicographically larger UID) yields and accepts the incoming offer
    return currentUserId > incomingFromUserId
      ? 'resolve-glare-accept'
      : 'resolve-glare-keep-outgoing';
  }

  // Already ringing, connecting, or talking on another call -> line is busy
  return 'reply-busy';
}

export type IncomingSignalCategory =
  | 'answer'
  | 'ice-candidate'
  | 'renegotiate-offer'
  | 'busy'
  | 'rejected'
  | 'hangup'
  | 'unknown';

export function classifyIncomingCallSignal(
  signal: Record<string, unknown>
): IncomingSignalCategory {
  const kind = String(signal.kind || '').toLowerCase();
  const reason = String(signal.reason || '').toLowerCase();

  if (kind === 'busy' || (kind === 'reject' && reason === 'busy')) {
    return 'busy';
  }
  if (kind === 'reject') {
    return 'rejected';
  }
  if (kind === 'hangup') {
    return 'hangup';
  }
  if (kind === 'answer') {
    return 'answer';
  }
  if (kind === 'ice-candidate') {
    return 'ice-candidate';
  }
  if (kind === 'offer' && Boolean(signal.iceRestart)) {
    return 'renegotiate-offer';
  }
  return 'unknown';
}

/**
 * Determines whether an incoming call offer should be processed or skipped as stale.
 *
 * - Real-time offers arriving AFTER the initial Firestore snapshot (`isInitialSnapshot === false`)
 *   are ALWAYS accepted regardless of local device clock skew (e.g. a laptop clock running
 *   several minutes ahead of UTC).
 * - Only offers already sitting in Firestore during the initial page-load snapshot are
 *   checked against `maxInitialAgeMs`.
 */
export function shouldAcceptIncomingCallOffer(params: {
  isInitialSnapshot: boolean;
  createdAtMs: number | null | undefined;
  nowMs?: number;
  maxInitialAgeMs?: number;
}): boolean {
  if (!params.isInitialSnapshot) {
    return true;
  }
  if (
    params.createdAtMs === null ||
    params.createdAtMs === undefined ||
    !Number.isFinite(params.createdAtMs)
  ) {
    return true;
  }
  const now = params.nowMs ?? Date.now();
  const maxAge = params.maxInitialAgeMs ?? 90_000;
  return now - params.createdAtMs <= maxAge;
}

/**
 * Maps microphone / WebRTC acquisition errors to specific, actionable messages
 * instead of blaming microphone permissions for every failure.
 */
export function classifyCallStartError(err: unknown, context: 'outgoing' | 'incoming'): string {
  const name =
    err && typeof err === 'object' && 'name' in err
      ? String((err as { name?: unknown }).name ?? '')
      : '';
  const message =
    err instanceof Error
      ? err.message
      : err && typeof err === 'object' && 'message' in err
        ? String((err as { message?: unknown }).message ?? '')
        : '';

  if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
    return context === 'outgoing'
      ? 'Microphone permission was blocked. Allow microphone access in your browser address bar and try again.'
      : 'Microphone permission was blocked. Allow microphone access to answer this call.';
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return 'No microphone was detected on this device. Connect a headset or mic and try again.';
  }
  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return 'Your microphone is currently in use by another app or tab. Close the other app and try again.';
  }
  if (name === 'OverconstrainedError') {
    return 'Could not initialize your microphone audio settings. Please try again.';
  }
  if (message.toLowerCase().includes('secure context') || message.toLowerCase().includes('https')) {
    return 'Audio calls require a secure HTTPS connection.';
  }
  if (message.toLowerCase().includes('blocked')) {
    return 'Cannot place a call while messaging is blocked with this user.';
  }
  if (message) {
    return message;
  }
  return context === 'outgoing'
    ? 'Could not start the audio call. Please check your microphone and internet connection.'
    : 'Could not answer the audio call. Please check your microphone and internet connection.';
}

export const DEFAULT_STUN_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun2.l.google.com:19302' },
  { urls: 'stun:stun.cloudflare.com:3478' },
  { urls: 'stun:global.stun.twilio.com:3478' },
  { urls: 'stun:openrelay.metered.ca:80' },
];

/**
 * Fallback public OpenRelay TURN servers used only when no dedicated TURN provider
 * (Metered / Cloudflare / custom TURN env) is configured. Ensures NAT traversal
 * over standard ports 80 & 443 (UDP and TCP) for symmetric NAT / mobile 4G networks.
 */
export const FALLBACK_PUBLIC_TURN_SERVERS: RTCIceServer[] = [
  {
    urls: 'turn:openrelay.metered.ca:80',
    username: 'openrelayproject',
    credential: 'openrelayproject',
  },
  {
    urls: 'turn:openrelay.metered.ca:443',
    username: 'openrelayproject',
    credential: 'openrelayproject',
  },
  {
    urls: 'turn:openrelay.metered.ca:443?transport=tcp',
    username: 'openrelayproject',
    credential: 'openrelayproject',
  },
];

export function mergeIceServers(
  dynamicServers: RTCIceServer[] | null | undefined,
  includeFallbackTurn = true
): RTCIceServer[] {
  const result: RTCIceServer[] = [];
  const seenKeys = new Set<string>();
  let hasTurn = false;

  const pushServer = (srv: RTCIceServer) => {
    const urls = Array.isArray(srv.urls) ? srv.urls : [srv.urls];
    const cleanUrls = urls.map((u) => String(u || '').trim()).filter(Boolean);
    if (cleanUrls.length === 0) return;

    const key = `${cleanUrls.join('|')}::${srv.username ?? ''}`;
    if (seenKeys.has(key)) return;
    seenKeys.add(key);

    if (cleanUrls.some((u) => /^turns?:/i.test(u))) {
      hasTurn = true;
    }

    const entry: RTCIceServer = {
      urls: cleanUrls.length === 1 ? cleanUrls[0] : cleanUrls,
    };
    if (srv.username) entry.username = srv.username;
    if (srv.credential) entry.credential = srv.credential;
    result.push(entry);
  };

  for (const s of DEFAULT_STUN_SERVERS) {
    pushServer(s);
  }

  if (Array.isArray(dynamicServers)) {
    for (const s of dynamicServers) {
      if (s && typeof s === 'object' && 'urls' in s) {
        pushServer(s);
      }
    }
  }

  if (!hasTurn && includeFallbackTurn) {
    for (const s of FALLBACK_PUBLIC_TURN_SERVERS) {
      pushServer(s);
    }
  }

  return result;
}
