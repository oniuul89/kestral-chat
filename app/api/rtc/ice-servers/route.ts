import { NextResponse } from 'next/server';
import {
  DEFAULT_STUN_SERVERS,
  FALLBACK_PUBLIC_TURN_SERVERS,
  mergeIceServers,
} from '@/lib/messaging/call-state';

export const dynamic = 'force-dynamic';

async function fetchMeteredTurnServers(): Promise<RTCIceServer[] | null> {
  const domain = (process.env.METERED_DOMAIN || '').trim().replace(/^https?:\/\//i, '').replace(/\/+$/, '');
  const apiKey = (process.env.METERED_API_KEY || '').trim();
  if (!domain || !apiKey) return null;

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    const res = await fetch(
      `https://${domain}/api/v1/turn/credentials?apiKey=${encodeURIComponent(apiKey)}`,
      { signal: controller.signal, cache: 'no-store' }
    );
    clearTimeout(timer);
    if (!res.ok) return null;
    const data = (await res.json()) as unknown;
    if (!Array.isArray(data)) return null;
    return data as RTCIceServer[];
  } catch {
    return null;
  }
}

async function fetchCloudflareTurnServers(): Promise<RTCIceServer[] | null> {
  const tokenId = (process.env.CLOUDFLARE_TURN_TOKEN_ID || '').trim();
  const apiToken = (process.env.CLOUDFLARE_TURN_API_TOKEN || '').trim();
  if (!tokenId || !apiToken) return null;

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    const res = await fetch(
      `https://rtc.live.cloudflare.com/v1/turn/keys/${encodeURIComponent(tokenId)}/credentials/generate`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ ttl: 86400 }),
        signal: controller.signal,
        cache: 'no-store',
      }
    );
    clearTimeout(timer);
    if (!res.ok) return null;
    const json = (await res.json()) as { iceServers?: RTCIceServer | RTCIceServer[] };
    if (!json.iceServers) return null;
    return Array.isArray(json.iceServers) ? json.iceServers : [json.iceServers];
  } catch {
    return null;
  }
}

function getEnvConfiguredTurnServers(): RTCIceServer[] {
  const rawUrls = (process.env.TURN_URLS || process.env.NEXT_PUBLIC_TURN_URL || '').trim();
  if (!rawUrls) return [];

  const urls = rawUrls
    .split(',')
    .map((u) => u.trim())
    .filter(Boolean);
  if (urls.length === 0) return [];

  const username = (process.env.TURN_USERNAME || process.env.NEXT_PUBLIC_TURN_USERNAME || '').trim();
  const credential = (
    process.env.TURN_CREDENTIAL ||
    process.env.NEXT_PUBLIC_TURN_CREDENTIAL ||
    ''
  ).trim();

  const server: RTCIceServer = {
    urls: urls.length === 1 ? urls[0] : urls,
  };
  if (username) server.username = username;
  if (credential) server.credential = credential;
  return [server];
}

export async function GET() {
  const dynamicServers: RTCIceServer[] = [];

  const [cloudflare, metered] = await Promise.all([
    fetchCloudflareTurnServers(),
    fetchMeteredTurnServers(),
  ]);

  if (cloudflare) dynamicServers.push(...cloudflare);
  if (metered) dynamicServers.push(...metered);
  dynamicServers.push(...getEnvConfiguredTurnServers());

  const hasDedicatedTurn = dynamicServers.some((s) => {
    const urls = Array.isArray(s.urls) ? s.urls : [s.urls];
    return urls.some((u) => /^turns?:/i.test(String(u || '')));
  });

  const iceServers = mergeIceServers(
    dynamicServers.length > 0 ? dynamicServers : [...DEFAULT_STUN_SERVERS, ...FALLBACK_PUBLIC_TURN_SERVERS],
    true
  );

  return NextResponse.json(
    {
      iceServers,
      relayTier: hasDedicatedTurn ? 'dedicated' : 'public-fallback',
    },
    {
      headers: {
        'Cache-Control': 'no-store, max-age=0',
      },
    }
  );
}
