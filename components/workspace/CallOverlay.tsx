'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Mic, MicOff, Phone, PhoneMissed, PhoneOff, Volume2 } from 'lucide-react';
import { UserAvatar } from '@/components/ui/UserAvatar';
import { formatDuration } from '@/lib/messaging/formatters';
import {
  extractIceCandidates,
  serializeIceCandidate,
  type QueuedCallSignal,
} from '@/lib/messaging/realtime';
import {
  classifyCallStartError,
  classifyIncomingCallSignal,
  mergeIceServers,
  type CallLifecycleStatus,
} from '@/lib/messaging/call-state';
import {
  closeDesktopNotificationsByTag,
  playCallBusyTone,
  startCallRingtone,
  unlockAlertAudio,
} from '@/lib/messaging/alerts';

export interface ActiveCallSession {
  callId: string;
  conversationId: string;
  peerUserId: string;
  peerName: string;
  peerAvatarUrl: string | null;
  callKind: 'audio';
  direction: 'outgoing' | 'incoming';
  status: CallLifecycleStatus;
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
  onNotifyInfo?: (msg: string) => void;
  onStatusChange?: (status: CallLifecycleStatus) => void;
  soundEnabled?: boolean;
}

interface CachedIceConfig {
  servers: RTCIceServer[];
  fetchedAt: number;
}

let cachedIceConfig: CachedIceConfig | null = null;
const ICE_CACHE_TTL_MS = 10 * 60 * 1000;

async function resolveIceServers(): Promise<RTCIceServer[]> {
  if (cachedIceConfig && Date.now() - cachedIceConfig.fetchedAt < ICE_CACHE_TTL_MS) {
    return cachedIceConfig.servers;
  }

  const clientEnvTurn: RTCIceServer[] = [];
  const publicTurnUrl = process.env.NEXT_PUBLIC_TURN_URL;
  if (publicTurnUrl) {
    clientEnvTurn.push({
      urls: publicTurnUrl,
      username: process.env.NEXT_PUBLIC_TURN_USERNAME || undefined,
      credential: process.env.NEXT_PUBLIC_TURN_CREDENTIAL || undefined,
    });
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2500);
    const res = await fetch('/api/rtc/ice-servers', {
      signal: controller.signal,
      cache: 'no-store',
    });
    clearTimeout(timer);
    if (res.ok) {
      const json = (await res.json()) as { iceServers?: RTCIceServer[] };
      if (Array.isArray(json.iceServers) && json.iceServers.length > 0) {
        const merged = mergeIceServers([...json.iceServers, ...clientEnvTurn], true);
        cachedIceConfig = { servers: merged, fetchedAt: Date.now() };
        return merged;
      }
    }
  } catch {
    // Fall back to built-in STUN + OpenRelay TURN
  }

  const fallback = mergeIceServers(clientEnvTurn, true);
  cachedIceConfig = { servers: fallback, fetchedAt: Date.now() };
  return fallback;
}

function createAudioPeerConnection(iceServers: RTCIceServer[]): RTCPeerConnection {
  return new RTCPeerConnection({
    iceServers,
    iceTransportPolicy: 'all',
    iceCandidatePoolSize: 8,
    bundlePolicy: 'max-bundle',
    rtcpMuxPolicy: 'require',
  });
}

async function acquireMicrophoneStream(): Promise<MediaStream> {
  if (typeof window !== 'undefined' && !window.isSecureContext) {
    throw new Error('Audio calls require a secure HTTPS connection.');
  }
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
    throw new Error('Microphone is not supported in this browser.');
  }
  try {
    return await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
        channelCount: 1,
      },
      video: false,
    });
  } catch (err) {
    const name =
      err && typeof err === 'object' && 'name' in err
        ? String((err as { name?: unknown }).name ?? '')
        : '';
    // Only retry with bare constraints for constraint/device negotiation failures,
    // never retry permission denials twice.
    if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || name === 'NotFoundError') {
      throw err;
    }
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
  onNotifyInfo,
  onStatusChange,
  soundEnabled = true,
}: CallOverlayProps) {
  const [status, setStatus] = useState<CallLifecycleStatus>(session.status);
  const [reconnecting, setReconnecting] = useState(false);
  const [micEnabled, setMicEnabled] = useState(true);
  const [audioBlocked, setAudioBlocked] = useState(false);
  const [remoteSpeaking, setRemoteSpeaking] = useState(false);
  const [durationMs, setDurationMs] = useState(0);

  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const remoteStreamRef = useRef<MediaStream | null>(null);
  const remoteAudioRef = useRef<HTMLAudioElement>(null);
  const analyserCleanupRef = useRef<(() => void) | null>(null);

  const pendingRemoteIceRef = useRef<RTCIceCandidateInit[]>([]);
  const outgoingIceBatchRef = useRef<Record<string, string | number | null>[]>([]);
  const outgoingIceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const disconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const iceRestartTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const busyCloseTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const busyToneStopRef = useRef<(() => void) | null>(null);

  const sdpSentRef = useRef(false);
  const firstIceSentRef = useRef(false);
  const remoteDescriptionReadyRef = useRef(false);
  const iceRestartAttemptedRef = useRef(false);
  const processedSignalIdsRef = useRef<Set<string>>(new Set());
  const closedRef = useRef(false);
  const acceptingRef = useRef(false);
  const micEnabledRef = useRef(true);

  const sendSignalRef = useRef(sendSignal);
  const onCloseCallRef = useRef(onCloseCall);
  const onNotifyErrorRef = useRef(onNotifyError);
  const onNotifyInfoRef = useRef(onNotifyInfo);
  useEffect(() => {
    sendSignalRef.current = sendSignal;
    onCloseCallRef.current = onCloseCall;
    onNotifyErrorRef.current = onNotifyError;
    onNotifyInfoRef.current = onNotifyInfo;
  }, [sendSignal, onCloseCall, onNotifyError, onNotifyInfo]);

  const stopAnalyser = useCallback(() => {
    if (analyserCleanupRef.current) {
      analyserCleanupRef.current();
      analyserCleanupRef.current = null;
    }
    setRemoteSpeaking(false);
  }, []);

  const attachRemoteLevelMonitor = useCallback(
    (stream: MediaStream) => {
      stopAnalyser();
      if (typeof window === 'undefined') return;
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;

      try {
        const ctx = new AudioCtx();
        const source = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        source.connect(analyser);
        const data = new Uint8Array(analyser.frequencyBinCount);

        const interval = setInterval(() => {
          if (closedRef.current) return;
          if (ctx.state === 'suspended') {
            void ctx.resume().catch(() => undefined);
          }
          analyser.getByteFrequencyData(data);
          let sum = 0;
          for (let i = 0; i < data.length; i += 1) sum += data[i];
          const avg = sum / data.length;
          setRemoteSpeaking(avg > 10);
        }, 160);

        analyserCleanupRef.current = () => {
          clearInterval(interval);
          try {
            source.disconnect();
            analyser.disconnect();
            void ctx.close();
          } catch {
            // Ignore cleanup errors
          }
        };
      } catch {
        // AudioContext monitor is optional visual feedback
      }
    },
    [stopAnalyser]
  );

  const attemptPlayRemoteAudio = useCallback(
    async (forceRebind = false) => {
      const audioEl = remoteAudioRef.current;
      let remoteStream = remoteStreamRef.current;

      // Fallback: recover any live inbound audio track from RTCRtpReceivers if ontrack fired early
      if (!remoteStream && pcRef.current) {
        const receiverTracks = pcRef.current
          .getReceivers()
          .map((r) => r.track)
          .filter((t): t is MediaStreamTrack => Boolean(t && t.kind === 'audio' && t.readyState === 'live'));
        if (receiverTracks.length > 0) {
          remoteStream = new MediaStream(receiverTracks);
          remoteStreamRef.current = remoteStream;
          attachRemoteLevelMonitor(remoteStream);
        }
      }

      if (!audioEl || !remoteStream) return;

      for (const track of remoteStream.getAudioTracks()) {
        track.enabled = true;
      }

      if (forceRebind || audioEl.srcObject !== remoteStream) {
        if (forceRebind) {
          audioEl.srcObject = null;
        }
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
    },
    [attachRemoteLevelMonitor]
  );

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
    void Promise.resolve(
      sendSignalRef.current(session.peerUserId, session.conversationId, {
        kind: 'ice-candidate',
        callId: session.callId,
        callKind: 'audio',
        candidates: batch,
      })
    ).catch(() => undefined);
  }, [session.callId, session.conversationId, session.peerUserId]);

  const queueOutgoingIce = useCallback(
    (cand: RTCIceCandidate) => {
      if (closedRef.current) return;
      const serialized = serializeIceCandidate(cand);
      if (!serialized.candidate) return;

      if (!sdpSentRef.current) {
        outgoingIceBatchRef.current.push(serialized);
        return;
      }

      if (!firstIceSentRef.current) {
        firstIceSentRef.current = true;
        void Promise.resolve(
          sendSignalRef.current(session.peerUserId, session.conversationId, {
            kind: 'ice-candidate',
            callId: session.callId,
            callKind: 'audio',
            candidates: [serialized],
          })
        ).catch(() => undefined);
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
    if (iceRestartTimerRef.current) {
      clearTimeout(iceRestartTimerRef.current);
      iceRestartTimerRef.current = null;
    }
    if (busyCloseTimerRef.current) {
      clearTimeout(busyCloseTimerRef.current);
      busyCloseTimerRef.current = null;
    }
    if (busyToneStopRef.current) {
      busyToneStopRef.current();
      busyToneStopRef.current = null;
    }
    stopAnalyser();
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
  }, [stopAnalyser]);

  const safeClose = useCallback(() => {
    if (closedRef.current) return;
    closedRef.current = true;
    cleanupMedia();
    onCloseCallRef.current();
  }, [cleanupMedia]);

  const triggerBusyState = useCallback(() => {
    if (closedRef.current) return;
    // Release microphone & peer connection immediately while displaying "Line busy"
    cleanupMedia();
    setStatus('busy');
    if (soundEnabled) {
      busyToneStopRef.current = playCallBusyTone();
    }
    onNotifyInfoRef.current?.(`${session.peerName} is on another call (Line busy)`);
    busyCloseTimerRef.current = setTimeout(() => {
      safeClose();
    }, 2800);
  }, [cleanupMedia, safeClose, session.peerName, soundEnabled]);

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

  const triggerIceRestart = useCallback(async () => {
    const pc = pcRef.current;
    if (
      closedRef.current ||
      !pc ||
      session.direction !== 'outgoing' ||
      iceRestartAttemptedRef.current ||
      pc.signalingState !== 'stable'
    ) {
      return;
    }
    iceRestartAttemptedRef.current = true;
    setReconnecting(true);
    try {
      if (typeof pc.restartIce === 'function') {
        pc.restartIce();
      }
      const offer = await pc.createOffer({
        iceRestart: true,
        offerToReceiveAudio: true,
        offerToReceiveVideo: false,
      });
      if (closedRef.current || pcRef.current !== pc) return;
      await pc.setLocalDescription(offer);
      await sendSignalRef.current(session.peerUserId, session.conversationId, {
        kind: 'offer',
        callId: session.callId,
        callKind: 'audio',
        iceRestart: true,
        sdp: { type: offer.type, sdp: offer.sdp },
      });
      flushOutgoingIce();
    } catch {
      // Fall through to normal disconnect timer if renegotiation fails
    }
  }, [flushOutgoingIce, session.callId, session.conversationId, session.direction, session.peerUserId]);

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
        ev.track.enabled = true;

        const stream =
          ev.streams && ev.streams[0] ? ev.streams[0] : new MediaStream([ev.track]);
        remoteStreamRef.current = stream;

        if (remoteAudioRef.current) {
          remoteAudioRef.current.srcObject = stream;
        }
        attachRemoteLevelMonitor(stream);

        ev.track.onunmute = () => {
          void attemptPlayRemoteAudio(true);
        };

        void attemptPlayRemoteAudio(false);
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
          if (iceRestartTimerRef.current) {
            clearTimeout(iceRestartTimerRef.current);
            iceRestartTimerRef.current = null;
          }
          setReconnecting(false);
          setStatus('connected');

          // Ensure local microphone sender track matches current mute state
          for (const sender of pc.getSenders()) {
            if (sender.track && sender.track.kind === 'audio') {
              sender.track.enabled = micEnabledRef.current;
            }
          }
          void attemptPlayRemoteAudio(true);
        } else if (iceState === 'checking') {
          if (!iceRestartTimerRef.current && session.direction === 'outgoing') {
            iceRestartTimerRef.current = setTimeout(() => {
              if (!closedRef.current && pcRef.current === pc) {
                if (pc.iceConnectionState === 'checking' || pc.iceConnectionState === 'disconnected') {
                  void triggerIceRestart();
                }
              }
            }, 7000);
          }
        } else if (iceState === 'disconnected' || connState === 'disconnected') {
          setReconnecting(true);
          if (session.direction === 'outgoing' && !iceRestartAttemptedRef.current) {
            void triggerIceRestart();
          }
          if (!disconnectTimerRef.current) {
            disconnectTimerRef.current = setTimeout(() => {
              if (!closedRef.current) {
                onNotifyErrorRef.current('Audio call connection lost.');
                safeClose();
              }
            }, 12_000);
          }
        } else if (connState === 'failed' || iceState === 'failed') {
          if (session.direction === 'outgoing' && !iceRestartAttemptedRef.current) {
            void triggerIceRestart();
            return;
          }
          onNotifyErrorRef.current(
            'Could not connect audio across networks. Try again on a stable connection.'
          );
          safeClose();
        } else if (connState === 'closed') {
          safeClose();
        }
      };

      pc.oniceconnectionstatechange = handleStateChange;
      pc.onconnectionstatechange = handleStateChange;
    },
    [
      attachRemoteLevelMonitor,
      attemptPlayRemoteAudio,
      flushOutgoingIce,
      queueOutgoingIce,
      safeClose,
      session.direction,
      triggerIceRestart,
    ]
  );

  // Start outgoing audio call with strict per-effect cancellation (prevents React Strict Mode double-offer)
  useEffect(() => {
    closedRef.current = false;
    let effectCancelled = false;

    const startOutgoing = async () => {
      let localStream: MediaStream | null = null;
      let pc: RTCPeerConnection | null = null;
      try {
        // Acquire mic and fresh ICE/TURN servers in parallel for fast call setup
        const [micStream, iceServers] = await Promise.all([
          acquireMicrophoneStream(),
          resolveIceServers(),
        ]);
        localStream = micStream;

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

        pc = createAudioPeerConnection(iceServers);
        pcRef.current = pc;
        attachPeerHandlers(pc);

        pc.addTrack(audioTrack, localStream);

        const offer = await pc.createOffer({
          offerToReceiveAudio: true,
          offerToReceiveVideo: false,
        });
        if (effectCancelled || closedRef.current) return;

        await pc.setLocalDescription(offer);
        if (effectCancelled || closedRef.current) return;

        // Await sending the offer FIRST; if signaling fails, surface the real error immediately
        await sendSignalRef.current(session.peerUserId, session.conversationId, {
          kind: 'offer',
          callId: session.callId,
          callKind: 'audio',
          sdp: { type: offer.type, sdp: offer.sdp },
        });
        if (effectCancelled || closedRef.current) return;

        sdpSentRef.current = true;
        flushOutgoingIce();
      } catch (err) {
        if (effectCancelled || closedRef.current) {
          localStream?.getTracks().forEach((t) => t.stop());
          pc?.close();
          return;
        }
        onNotifyErrorRef.current(classifyCallStartError(err, 'outgoing'));
        void Promise.resolve(
          sendSignalRef.current(session.peerUserId, session.conversationId, {
            kind: 'hangup',
            callId: session.callId,
            callKind: 'audio',
          })
        ).catch(() => undefined);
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

  // Process EVERY queued incoming signal in FIFO order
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

      const category = classifyIncomingCallSignal(sig);

      if (category === 'answer' && sig.sdp && pcRef.current) {
        const pc = pcRef.current;
        if (pc.signalingState !== 'have-local-offer') continue;
        setStatus((curr) => (curr === 'connected' ? 'connected' : 'connecting'));
        void pc
          .setRemoteDescription(new RTCSessionDescription(sig.sdp as RTCSessionDescriptionInit))
          .then(() => {
            remoteDescriptionReadyRef.current = true;
            return flushPendingRemoteIce(pc);
          })
          .then(() => attemptPlayRemoteAudio(false))
          .catch((err) => {
            console.error('[CallOverlay] Failed to apply remote answer:', err);
          });
      } else if (category === 'renegotiate-offer' && sig.sdp && pcRef.current) {
        const pc = pcRef.current;
        setReconnecting(true);
        void (async () => {
          try {
            await pc.setRemoteDescription(
              new RTCSessionDescription(sig.sdp as RTCSessionDescriptionInit)
            );
            remoteDescriptionReadyRef.current = true;
            await flushPendingRemoteIce(pc);
            const answer = await pc.createAnswer();
            if (closedRef.current || pcRef.current !== pc) return;
            await pc.setLocalDescription(answer);
            await sendSignalRef.current(session.peerUserId, session.conversationId, {
              kind: 'answer',
              callId: session.callId,
              callKind: 'audio',
              sdp: { type: answer.type, sdp: answer.sdp },
            });
            flushOutgoingIce();
          } catch (err) {
            console.error('[CallOverlay] ICE restart renegotiation failed:', err);
          }
        })();
      } else if (category === 'ice-candidate') {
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
      } else if (category === 'busy') {
        triggerBusyState();
        break;
      } else if (category === 'rejected') {
        onNotifyInfoRef.current?.(`${session.peerName} declined the call.`);
        safeClose();
        break;
      } else if (category === 'hangup') {
        safeClose();
        break;
      }
    }

    if (consumedIds.length > 0) {
      onConsumeSignals(consumedIds);
    }
  }, [
    attemptPlayRemoteAudio,
    flushOutgoingIce,
    flushPendingRemoteIce,
    incomingSignals,
    onConsumeSignals,
    safeClose,
    session.callId,
    session.conversationId,
    session.peerName,
    session.peerUserId,
    triggerBusyState,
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
      void Promise.resolve(
        sendSignalRef.current(session.peerUserId, session.conversationId, {
          kind: 'hangup',
          callId: session.callId,
          callKind: 'audio',
        })
      ).catch(() => undefined);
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

  // Guard against getting stuck forever on "Connecting audio…"
  useEffect(() => {
    if (status !== 'connecting') return;
    const timeout = setTimeout(() => {
      if (closedRef.current) return;
      onNotifyErrorRef.current(
        'Audio connection timed out across networks. Please try calling again.'
      );
      void Promise.resolve(
        sendSignalRef.current(session.peerUserId, session.conversationId, {
          kind: 'hangup',
          callId: session.callId,
          callKind: 'audio',
        })
      ).catch(() => undefined);
      safeClose();
    }, 25_000);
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

    // Unlock browser audio synchronously inside the Accept click gesture before any await
    unlockAlertAudio();
    if (remoteAudioRef.current) {
      remoteAudioRef.current.muted = false;
      remoteAudioRef.current.volume = 1;
    }

    try {
      const [stream, iceServers] = await Promise.all([
        acquireMicrophoneStream(),
        resolveIceServers(),
      ]);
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

      const pc = createAudioPeerConnection(iceServers);
      pcRef.current = pc;
      attachPeerHandlers(pc);

      await pc.setRemoteDescription(new RTCSessionDescription(session.offer));
      if (closedRef.current) return;
      remoteDescriptionReadyRef.current = true;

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

      await sendSignalRef.current(session.peerUserId, session.conversationId, {
        kind: 'answer',
        callId: session.callId,
        callKind: 'audio',
        sdp: { type: answer.type, sdp: answer.sdp },
      });
      if (closedRef.current) return;

      sdpSentRef.current = true;
      flushOutgoingIce();

      await attemptPlayRemoteAudio(true);
    } catch (err) {
      if (closedRef.current) return;
      onNotifyErrorRef.current(classifyCallStartError(err, 'incoming'));
      void Promise.resolve(
        sendSignalRef.current(session.peerUserId, session.conversationId, {
          kind: 'reject',
          callId: session.callId,
          callKind: 'audio',
        })
      ).catch(() => undefined);
      safeClose();
    }
  };

  const handleHangup = () => {
    if (status !== 'busy') {
      void Promise.resolve(
        sendSignalRef.current(session.peerUserId, session.conversationId, {
          kind: session.direction === 'incoming' && status === 'ringing' ? 'reject' : 'hangup',
          callId: session.callId,
          callKind: 'audio',
        })
      ).catch(() => undefined);
    }
    safeClose();
  };

  const toggleMic = () => {
    const next = !micEnabled;
    micEnabledRef.current = next;
    setMicEnabled(next);
    localStreamRef.current?.getAudioTracks().forEach((t) => {
      t.enabled = next;
    });
    if (audioBlocked) {
      void attemptPlayRemoteAudio(true);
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
          {status === 'connected' && remoteSpeaking && (
            <span
              aria-hidden="true"
              className="absolute w-24 h-24 rounded-full ring-2 ring-emerald-400/60 bg-emerald-500/15 animate-pulse"
            />
          )}
          {status === 'busy' && (
            <span
              aria-hidden="true"
              className="absolute w-24 h-24 rounded-full bg-amber-500/20"
            />
          )}
          <UserAvatar
            name={session.peerName}
            avatarUrl={session.peerAvatarUrl}
            size="xl"
            isOnline={status !== 'busy'}
          />
        </div>

        <div className="text-center space-y-1.5">
          <h3 className="font-display text-xl font-bold">{session.peerName}</h3>
          {status === 'busy' ? (
            <div className="space-y-1">
              <p className="inline-flex items-center gap-1.5 text-sm font-semibold text-amber-400">
                <PhoneMissed className="w-4 h-4" aria-hidden="true" />
                <span>Line busy</span>
              </p>
              <p className="text-xs text-slate-400">
                {session.peerName} is currently on another call
              </p>
            </div>
          ) : (
            <p className="text-xs font-mono-tabular text-slate-300">
              {status === 'ringing'
                ? session.direction === 'incoming'
                  ? 'Incoming audio call…'
                  : 'Calling…'
                : status === 'connecting'
                  ? 'Connecting audio…'
                  : reconnecting
                    ? 'Reconnecting audio…'
                    : formatDuration(durationMs)}
            </p>
          )}
        </div>

        {audioBlocked && status !== 'ringing' && status !== 'busy' && (
          <button
            type="button"
            onClick={() => void attemptPlayRemoteAudio(true)}
            className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 px-4 py-2 text-xs font-semibold text-white transition-colors"
          >
            <Volume2 className="w-4 h-4" aria-hidden="true" />
            Tap to hear call audio
          </button>
        )}

        <div className="flex items-center gap-4">
          {status === 'busy' ? (
            <button
              type="button"
              onClick={handleHangup}
              aria-label="Close busy call notice"
              className="h-11 px-6 rounded-full bg-slate-800 hover:bg-slate-700 text-sm font-semibold text-white transition-colors"
            >
              Close
            </button>
          ) : session.direction === 'incoming' && status === 'ringing' ? (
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
