'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Mic, MicOff, Phone, PhoneOff, Volume2 } from 'lucide-react';
import { UserAvatar } from '@/components/ui/UserAvatar';
import { formatDuration } from '@/lib/messaging/formatters';
import {
  extractIceCandidates,
  serializeIceCandidate,
  type QueuedCallSignal,
} from '@/lib/messaging/realtime';
import {
  closeDesktopNotificationsByTag,
  startCallRingtone,
} from '@/lib/messaging/alerts';

export interface ActiveCallSession {
  callId: string;
  conversationId: string;
  peerUserId: string;
  peerName: string;
  peerAvatarUrl: string | null;
  callKind: 'audio';
  direction: 'outgoing' | 'incoming';
  status: 'ringing' | 'connecting' | 'connected' | 'ended';
  offer?: RTCSessionDescriptionInit;
}

interface CallOverlayProps {
  session: ActiveCallSession;
  sendSignal: (
    targetUserId: string,
    conversationId: string,
    signal: Record<string, unknown>
  ) => Promise<void> | void;
  incomingSignals: QueuedCallSignal[];
  onConsumeSignals: (signalIds: string[]) => void;
  onCloseCall: () => void;
  onNotifyError: (msg: string) => void;
  onStatusChange?: (status: ActiveCallSession['status']) => void;
  soundEnabled?: boolean;
}

function getIceServers(): RTCIceServer[] {
  const servers: RTCIceServer[] = [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun2.l.google.com:19302' },
    { urls: 'stun:stun3.l.google.com:19302' },
    { urls: 'stun:stun4.l.google.com:19302' },
    { urls: 'stun:global.stun.twilio.com:3478' },
  ];
  const turnUrl = process.env.NEXT_PUBLIC_TURN_URL;
  if (turnUrl) {
    servers.push({
      urls: turnUrl,
      username: process.env.NEXT_PUBLIC_TURN_USERNAME || undefined,
      credential: process.env.NEXT_PUBLIC_TURN_CREDENTIAL || undefined,
    });
  }
  return servers;
}

function createAudioPeerConnection(): RTCPeerConnection {
  return new RTCPeerConnection({
    iceServers: getIceServers(),
    iceCandidatePoolSize: 8,
    rtcpMuxPolicy: 'require',
  });
}

async function acquireMicrophoneStream(): Promise<MediaStream> {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
    throw new Error('Microphone is not supported in this browser.');
  }
  try {
    return await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
      video: false,
    });
  } catch {
    return navigator.mediaDevices.getUserMedia({ audio: true, video: false });
  }
}

export function CallOverlay({
  session,
  sendSignal,
  incomingSignals,
  onConsumeSignals,
  onCloseCall,
  onNotifyError,
  onStatusChange,
  soundEnabled = true,
}: CallOverlayProps) {
  const [status, setStatus] = useState<ActiveCallSession['status']>(session.status);
  const [reconnecting, setReconnecting] = useState(false);
  const [micEnabled, setMicEnabled] = useState(true);
  const [audioBlocked, setAudioBlocked] = useState(false);
  const [durationMs, setDurationMs] = useState(0);

  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const remoteStreamRef = useRef<MediaStream | null>(null);
  const remoteAudioRef = useRef<HTMLAudioElement>(null);

  const pendingRemoteIceRef = useRef<RTCIceCandidateInit[]>([]);
  const outgoingIceBatchRef = useRef<Record<string, string | number | null>[]>([]);
  const outgoingIceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const disconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const sdpSentRef = useRef(false);
  const firstIceSentRef = useRef(false);
  const remoteDescriptionReadyRef = useRef(false);
  const processedSignalIdsRef = useRef<Set<string>>(new Set());
  const closedRef = useRef(false);
  const acceptingRef = useRef(false);

  const sendSignalRef = useRef(sendSignal);
  const onCloseCallRef = useRef(onCloseCall);
  const onNotifyErrorRef = useRef(onNotifyError);
  useEffect(() => {
    sendSignalRef.current = sendSignal;
    onCloseCallRef.current = onCloseCall;
    onNotifyErrorRef.current = onNotifyError;
  }, [sendSignal, onCloseCall, onNotifyError]);

  const attemptPlayRemoteAudio = useCallback(async () => {
    const audioEl = remoteAudioRef.current;
    const remoteStream = remoteStreamRef.current;
    if (!audioEl || !remoteStream) return;
    if (audioEl.srcObject !== remoteStream) {
      audioEl.srcObject = remoteStream;
    }
    audioEl.muted = false;
    audioEl.volume = 1;
    try {
      await audioEl.play();
      if (!closedRef.current) {
        setAudioBlocked(false);
      }
    } catch {
      if (!closedRef.current) {
        setAudioBlocked(true);
      }
    }
  }, []);

  const flushOutgoingIce = useCallback(() => {
    if (outgoingIceTimerRef.current) {
      clearTimeout(outgoingIceTimerRef.current);
      outgoingIceTimerRef.current = null;
    }
    if (!sdpSentRef.current || outgoingIceBatchRef.current.length === 0 || closedRef.current) {
      return;
    }
    const batch = outgoingIceBatchRef.current;
    outgoingIceBatchRef.current = [];
    void sendSignalRef.current(session.peerUserId, session.conversationId, {
      kind: 'ice-candidate',
      callId: session.callId,
      callKind: 'audio',
      candidates: batch,
    });
  }, [session.callId, session.conversationId, session.peerUserId]);

  const queueOutgoingIce = useCallback(
    (cand: RTCIceCandidate) => {
      if (closedRef.current) return;
      const serialized = serializeIceCandidate(cand);
      if (!serialized.candidate) return;

      // Buffer candidates until the primary SDP offer/answer has been written to Firestore
      // so the remote peer always receives offer/answer before ICE candidates.
      if (!sdpSentRef.current) {
        outgoingIceBatchRef.current.push(serialized);
        return;
      }

      if (!firstIceSentRef.current) {
        firstIceSentRef.current = true;
        void sendSignalRef.current(session.peerUserId, session.conversationId, {
          kind: 'ice-candidate',
          callId: session.callId,
          callKind: 'audio',
          candidates: [serialized],
        });
        return;
      }

      outgoingIceBatchRef.current.push(serialized);
      if (outgoingIceBatchRef.current.length >= 6) {
        flushOutgoingIce();
        return;
      }
      if (!outgoingIceTimerRef.current) {
        outgoingIceTimerRef.current = setTimeout(flushOutgoingIce, 45);
      }
    },
    [flushOutgoingIce, session.callId, session.conversationId, session.peerUserId]
  );

  const cleanupMedia = useCallback(() => {
    if (outgoingIceTimerRef.current) {
      clearTimeout(outgoingIceTimerRef.current);
      outgoingIceTimerRef.current = null;
    }
    if (disconnectTimerRef.current) {
      clearTimeout(disconnectTimerRef.current);
      disconnectTimerRef.current = null;
    }
    outgoingIceBatchRef.current = [];
    sdpSentRef.current = false;
    firstIceSentRef.current = false;
    remoteDescriptionReadyRef.current = false;
    localStreamRef.current?.getTracks().forEach((t) => t.stop());
    localStreamRef.current = null;
    remoteStreamRef.current?.getTracks().forEach((t) => t.stop());
    remoteStreamRef.current = null;
    if (remoteAudioRef.current) {
      remoteAudioRef.current.pause();
      remoteAudioRef.current.srcObject = null;
    }
    if (pcRef.current) {
      pcRef.current.onicecandidate = null;
      pcRef.current.ontrack = null;
      pcRef.current.onconnectionstatechange = null;
      pcRef.current.oniceconnectionstatechange = null;
      pcRef.current.close();
      pcRef.current = null;
    }
  }, []);

  const safeClose = useCallback(() => {
    if (closedRef.current) return;
    closedRef.current = true;
    cleanupMedia();
    onCloseCallRef.current();
  }, [cleanupMedia]);

  const flushPendingRemoteIce = useCallback(async (pc: RTCPeerConnection) => {
    if (!remoteDescriptionReadyRef.current || !pc.remoteDescription) return;
    if (pendingRemoteIceRef.current.length === 0) return;
    const queued = pendingRemoteIceRef.current;
    pendingRemoteIceRef.current = [];
    for (const candidate of queued) {
      try {
        await pc.addIceCandidate(new RTCIceCandidate(candidate));
      } catch {
        // Ignore stale or incompatible ICE candidate
      }
    }
  }, []);

  const attachPeerHandlers = useCallback(
    (pc: RTCPeerConnection) => {
      pc.onicecandidate = (ev) => {
        if (ev.candidate) {
          queueOutgoingIce(ev.candidate);
        } else {
          flushOutgoingIce();
        }
      };

      pc.ontrack = (ev) => {
        if (ev.track.kind !== 'audio') return;

        // Always wrap ev.track in a fresh MediaStream so Safari/Chrome/Firefox
        // bind audio output reliably even when ev.streams is empty.
        const stream = new MediaStream([ev.track]);
        remoteStreamRef.current = stream;

        if (remoteAudioRef.current) {
          remoteAudioRef.current.srcObject = stream;
        }

        ev.track.onunmute = () => {
          void attemptPlayRemoteAudio();
        };

        void attemptPlayRemoteAudio();
      };

      const handleStateChange = () => {
        if (closedRef.current || pcRef.current !== pc) return;
        const iceState = pc.iceConnectionState;
        const connState = pc.connectionState;

        if (iceState === 'connected' || iceState === 'completed' || connState === 'connected') {
          if (disconnectTimerRef.current) {
            clearTimeout(disconnectTimerRef.current);
            disconnectTimerRef.current = null;
          }
          setReconnecting(false);
          setStatus('connected');
          void attemptPlayRemoteAudio();
        } else if (iceState === 'disconnected' || connState === 'disconnected') {
          setReconnecting(true);
          if (!disconnectTimerRef.current) {
            disconnectTimerRef.current = setTimeout(() => {
              if (!closedRef.current) {
                onNotifyErrorRef.current('Audio call connection lost.');
                safeClose();
              }
            }, 9000);
          }
        } else if (connState === 'failed' || connState === 'closed' || iceState === 'failed') {
          onNotifyErrorRef.current(
            'Could not connect audio between networks. Try again on a stable connection.'
          );
          safeClose();
        }
      };

      pc.oniceconnectionstatechange = handleStateChange;
      pc.onconnectionstatechange = handleStateChange;
    },
    [attemptPlayRemoteAudio, flushOutgoingIce, queueOutgoingIce, safeClose]
  );

  // Start outgoing audio call with strict per-effect cancellation (prevents React Strict Mode double-offer!)
  useEffect(() => {
    closedRef.current = false;
    let effectCancelled = false;

    const startOutgoing = async () => {
      let localStream: MediaStream | null = null;
      let pc: RTCPeerConnection | null = null;
      try {
        localStream = await acquireMicrophoneStream();
        if (effectCancelled || closedRef.current) {
          localStream.getTracks().forEach((t) => t.stop());
          return;
        }

        const audioTrack = localStream.getAudioTracks()[0];
        if (!audioTrack) {
          localStream.getTracks().forEach((t) => t.stop());
          throw new Error('No microphone audio track available.');
        }
        audioTrack.enabled = true;
        localStreamRef.current = localStream;

        pc = createAudioPeerConnection();
        pcRef.current = pc;
        attachPeerHandlers(pc);

        // Attach the real microphone track + MediaStream BEFORE createOffer
        pc.addTrack(audioTrack, localStream);

        const offer = await pc.createOffer({
          offerToReceiveAudio: true,
          offerToReceiveVideo: false,
        });
        if (effectCancelled || closedRef.current) return;

        await pc.setLocalDescription(offer);
        if (effectCancelled || closedRef.current) return;

        // Await sending the offer FIRST, then flush all buffered ICE candidates
        await sendSignalRef.current(session.peerUserId, session.conversationId, {
          kind: 'offer',
          callId: session.callId,
          callKind: 'audio',
          sdp: { type: offer.type, sdp: offer.sdp },
        });
        if (effectCancelled || closedRef.current) return;

        sdpSentRef.current = true;
        flushOutgoingIce();
      } catch {
        if (effectCancelled || closedRef.current) {
          localStream?.getTracks().forEach((t) => t.stop());
          pc?.close();
          return;
        }
        onNotifyErrorRef.current('Microphone permission is required for audio calls.');
        void sendSignalRef.current(session.peerUserId, session.conversationId, {
          kind: 'hangup',
          callId: session.callId,
          callKind: 'audio',
        });
        safeClose();
      }
    };

    if (session.direction === 'outgoing') {
      void startOutgoing();
    }

    return () => {
      effectCancelled = true;
      closedRef.current = true;
      cleanupMedia();
    };
  }, [
    attachPeerHandlers,
    cleanupMedia,
    flushOutgoingIce,
    safeClose,
    session.callId,
    session.conversationId,
    session.direction,
    session.peerUserId,
  ]);

  // Process EVERY queued incoming signal in FIFO order (zero dropped ICE candidates)
  useEffect(() => {
    if (incomingSignals.length === 0) return;

    const consumedIds: string[] = [];

    for (const item of incomingSignals) {
      if (processedSignalIdsRef.current.has(item.id)) continue;
      if (item.fromUserId !== session.peerUserId) continue;

      const sig = item.signal;
      const sigCallId = typeof sig.callId === 'string' ? sig.callId : null;
      if (sigCallId && session.callId && sigCallId !== session.callId) {
        consumedIds.push(item.id);
        processedSignalIdsRef.current.add(item.id);
        continue;
      }

      processedSignalIdsRef.current.add(item.id);
      consumedIds.push(item.id);

      const kind = String(sig.kind || '');
      if (kind === 'answer' && sig.sdp && pcRef.current) {
        const pc = pcRef.current;
        if (pc.signalingState !== 'have-local-offer') continue;
        setStatus('connecting');
        void pc
          .setRemoteDescription(new RTCSessionDescription(sig.sdp as RTCSessionDescriptionInit))
          .then(() => {
            remoteDescriptionReadyRef.current = true;
            return flushPendingRemoteIce(pc);
          })
          .then(() => attemptPlayRemoteAudio())
          .catch((err) => {
            console.error('[CallOverlay] Failed to apply remote answer:', err);
          });
      } else if (kind === 'ice-candidate') {
        const candidates = extractIceCandidates(sig);
        if (candidates.length > 0) {
          const pc = pcRef.current;
          if (pc && remoteDescriptionReadyRef.current && pc.remoteDescription) {
            for (const c of candidates) {
              void pc.addIceCandidate(new RTCIceCandidate(c)).catch(() => undefined);
            }
          } else {
            pendingRemoteIceRef.current.push(...candidates);
          }
        }
      } else if (kind === 'hangup' || kind === 'reject') {
        safeClose();
        break;
      }
    }

    if (consumedIds.length > 0) {
      onConsumeSignals(consumedIds);
    }
  }, [
    attemptPlayRemoteAudio,
    flushPendingRemoteIce,
    incomingSignals,
    onConsumeSignals,
    safeClose,
    session.callId,
    session.peerUserId,
  ]);

  // Propagate status transitions to parent and dismiss OS call notification once no longer ringing
  useEffect(() => {
    onStatusChange?.(status);
    if (status !== 'ringing') {
      void closeDesktopNotificationsByTag(`kestrel-call-${session.callId}`);
    }
  }, [onStatusChange, session.callId, status]);

  // Background-tab-safe pre-unlocked ringtone / ringback audio while ringing
  useEffect(() => {
    if (status !== 'ringing' || !soundEnabled) return;
    return startCallRingtone(session.direction);
  }, [status, session.direction, soundEnabled]);

  // Auto-timeout unanswered outgoing calls after 45 seconds
  useEffect(() => {
    if (session.direction !== 'outgoing' || status !== 'ringing') return;
    const timeout = setTimeout(() => {
      void sendSignalRef.current(session.peerUserId, session.conversationId, {
        kind: 'hangup',
        callId: session.callId,
        callKind: 'audio',
      });
      onNotifyErrorRef.current('No answer from recipient.');
      safeClose();
    }, 45_000);
    return () => clearTimeout(timeout);
  }, [
    safeClose,
    session.callId,
    session.conversationId,
    session.direction,
    session.peerUserId,
    status,
  ]);

  // Guard against getting stuck forever on "Connecting audio…" if a strict firewall blocks UDP
  useEffect(() => {
    if (status !== 'connecting') return;
    const timeout = setTimeout(() => {
      if (closedRef.current) return;
      onNotifyErrorRef.current(
        'Audio connection timed out. Please check your network and try calling again.'
      );
      void sendSignalRef.current(session.peerUserId, session.conversationId, {
        kind: 'hangup',
        callId: session.callId,
        callKind: 'audio',
      });
      safeClose();
    }, 20_000);
    return () => clearTimeout(timeout);
  }, [safeClose, session.callId, session.conversationId, session.peerUserId, status]);

  // Connected call timer
  useEffect(() => {
    if (status !== 'connected') return;
    const start = Date.now();
    const timer = setInterval(() => setDurationMs(Date.now() - start), 500);
    return () => clearInterval(timer);
  }, [status]);

  const handleAccept = async () => {
    if (acceptingRef.current || !session.offer || closedRef.current) return;
    acceptingRef.current = true;
    setStatus('connecting');

    // Unlock audio element synchronously inside the user's Accept click gesture
    if (remoteAudioRef.current) {
      remoteAudioRef.current.muted = false;
      remoteAudioRef.current.volume = 1;
    }

    try {
      const stream = await acquireMicrophoneStream();
      if (closedRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }

      localStreamRef.current = stream;
      const audioTrack = stream.getAudioTracks()[0];
      if (!audioTrack) {
        throw new Error('No microphone audio track available.');
      }
      audioTrack.enabled = true;

      const pc = createAudioPeerConnection();
      pcRef.current = pc;
      attachPeerHandlers(pc);

      await pc.setRemoteDescription(new RTCSessionDescription(session.offer));
      if (closedRef.current) return;
      remoteDescriptionReadyRef.current = true;

      // Reuse the offer's inbound audio transceiver in sendrecv mode so the SDP
      // answer matches the single audio m-line and sends mic audio back to User A.
      pc.addTrack(audioTrack, stream);
      for (const transceiver of pc.getTransceivers()) {
        if (
          transceiver.receiver.track?.kind === 'audio' ||
          transceiver.sender.track?.kind === 'audio'
        ) {
          if (transceiver.direction !== 'sendrecv') {
            transceiver.direction = 'sendrecv';
          }
        }
      }

      await flushPendingRemoteIce(pc);
      if (closedRef.current) return;

      const answer = await pc.createAnswer();
      if (closedRef.current) return;

      await pc.setLocalDescription(answer);
      if (closedRef.current) return;

      // Send answer FIRST, then flush User B's gathered ICE candidates
      await sendSignalRef.current(session.peerUserId, session.conversationId, {
        kind: 'answer',
        callId: session.callId,
        callKind: 'audio',
        sdp: { type: answer.type, sdp: answer.sdp },
      });
      if (closedRef.current) return;

      sdpSentRef.current = true;
      flushOutgoingIce();

      await attemptPlayRemoteAudio();
    } catch {
      if (closedRef.current) return;
      onNotifyErrorRef.current('Microphone permission is required to answer this audio call.');
      void sendSignalRef.current(session.peerUserId, session.conversationId, {
        kind: 'reject',
        callId: session.callId,
        callKind: 'audio',
      });
      safeClose();
    }
  };

  const handleHangup = () => {
    void sendSignalRef.current(session.peerUserId, session.conversationId, {
      kind: session.direction === 'incoming' && status === 'ringing' ? 'reject' : 'hangup',
      callId: session.callId,
      callKind: 'audio',
    });
    safeClose();
  };

  const toggleMic = () => {
    const next = !micEnabled;
    setMicEnabled(next);
    localStreamRef.current?.getAudioTracks().forEach((t) => {
      t.enabled = next;
    });
    if (audioBlocked) {
      void attemptPlayRemoteAudio();
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Audio call with ${session.peerName}`}
      className="fixed inset-0 z-50 bg-slate-950/90 backdrop-blur-md flex items-center justify-center p-4 text-white"
    >
      {/* Keep audio element mounted without display:none so mobile Safari/Chrome never suppress playback */}
      <audio ref={remoteAudioRef} autoPlay playsInline className="sr-only" />
      <div className="w-full max-w-sm rounded-3xl border border-slate-800 bg-slate-900 p-6 shadow-2xl flex flex-col items-center space-y-6 relative overflow-hidden">
        <div className="pt-4 relative flex items-center justify-center">
          {status === 'ringing' && (
            <span
              aria-hidden="true"
              className="absolute w-24 h-24 rounded-full bg-blue-500/20 animate-ping"
            />
          )}
          <UserAvatar
            name={session.peerName}
            avatarUrl={session.peerAvatarUrl}
            size="xl"
            isOnline
          />
        </div>

        <div className="text-center space-y-1">
          <h3 className="font-display text-xl font-bold">{session.peerName}</h3>
          <p className="text-xs font-mono-tabular text-slate-300">
            {status === 'ringing'
              ? session.direction === 'incoming'
                ? 'Incoming audio call…'
                : 'Calling…'
              : status === 'connecting'
                ? 'Connecting audio…'
                : reconnecting
                  ? 'Reconnecting…'
                  : formatDuration(durationMs)}
          </p>
        </div>

        {audioBlocked && status !== 'ringing' && (
          <button
            type="button"
            onClick={() => void attemptPlayRemoteAudio()}
            className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 px-4 py-2 text-xs font-semibold text-white transition-colors"
          >
            <Volume2 className="w-4 h-4" aria-hidden="true" />
            Tap to hear call audio
          </button>
        )}

        <div className="flex items-center gap-4">
          {session.direction === 'incoming' && status === 'ringing' ? (
            <>
              <button
                type="button"
                onClick={handleHangup}
                aria-label="Decline call"
                className="w-14 h-14 rounded-full bg-red-600 hover:bg-red-700 flex items-center justify-center transition-colors"
              >
                <PhoneOff className="w-6 h-6" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => void handleAccept()}
                aria-label="Accept audio call"
                className="w-14 h-14 rounded-full bg-emerald-600 hover:bg-emerald-700 flex items-center justify-center transition-colors"
              >
                <Phone className="w-6 h-6" aria-hidden="true" />
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={toggleMic}
                aria-label={micEnabled ? 'Mute microphone' : 'Unmute microphone'}
                className={`w-12 h-12 rounded-full flex items-center justify-center transition-colors ${
                  micEnabled ? 'bg-slate-800 hover:bg-slate-700' : 'bg-red-600/80'
                }`}
              >
                {micEnabled ? (
                  <Mic className="w-5 h-5" aria-hidden="true" />
                ) : (
                  <MicOff className="w-5 h-5" aria-hidden="true" />
                )}
              </button>
              <button
                type="button"
                onClick={handleHangup}
                aria-label="End call"
                className="w-14 h-14 rounded-full bg-red-600 hover:bg-red-700 flex items-center justify-center transition-colors"
              >
                <PhoneOff className="w-6 h-6" aria-hidden="true" />
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
