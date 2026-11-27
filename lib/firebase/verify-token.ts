import crypto from 'node:crypto';
import type { NextRequest } from 'next/server';
import firebaseConfig from '../../firebase-applet-config.json';

const GOOGLE_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';

interface CertCache {
  certs: Record<string, string>;
  expiresAt: number;
}

let certCache: CertCache | null = null;

async function getGooglePublicCerts(forceRefresh = false): Promise<Record<string, string>> {
  const now = Date.now();
  if (!forceRefresh && certCache && certCache.expiresAt > now) {
    return certCache.certs;
  }

  const res = await fetch(GOOGLE_CERTS_URL, { cache: 'no-store' });
  if (!res.ok) {
    if (certCache) return certCache.certs;
    throw new Error(`Failed to fetch Firebase public keys (${res.status})`);
  }

  const cacheControl = res.headers.get('cache-control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/);
  const ttlMs = maxAgeMatch ? Number(maxAgeMatch[1]) * 1000 : 300_000;
  const certs = (await res.json()) as Record<string, string>;

  certCache = {
    certs,
    expiresAt: now + ttlMs,
  };
  return certs;
}

function base64UrlDecode(input: string): Buffer {
  const normalized = input.replace(/-/g, '+').replace(/_/g, '/');
  const pad = normalized.length % 4;
  const padded = pad ? normalized + '='.repeat(4 - pad) : normalized;
  return Buffer.from(padded, 'base64');
}

export interface VerifiedFirebaseUser {
  uid: string;
  email: string;
  emailVerified: boolean;
  name?: string;
  picture?: string;
}

export async function verifyFirebaseIdToken(
  token: string | null | undefined
): Promise<VerifiedFirebaseUser | null> {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;

  try {
    const [headerB64, payloadB64, sigB64] = parts;
    const header = JSON.parse(base64UrlDecode(headerB64).toString('utf8')) as {
      alg?: string;
      kid?: string;
    };
    if (header.alg !== 'RS256' || !header.kid) return null;

    let certs = await getGooglePublicCerts(false);
    let pem = certs[header.kid];
    if (!pem) {
      certs = await getGooglePublicCerts(true);
      pem = certs[header.kid];
    }
    if (!pem) return null;

    const verifier = crypto.createVerify('RSA-SHA256');
    verifier.update(`${headerB64}.${payloadB64}`);
    verifier.end();

    const sigBuf = base64UrlDecode(sigB64);
    if (!verifier.verify(pem, sigBuf)) {
      return null;
    }

    const payload = JSON.parse(base64UrlDecode(payloadB64).toString('utf8')) as {
      aud?: string;
      iss?: string;
      sub?: string;
      exp?: number;
      iat?: number;
      auth_time?: number;
      email?: string;
      email_verified?: boolean;
      name?: string;
      picture?: string;
    };

    const nowSec = Math.floor(Date.now() / 1000);
    const projectId = firebaseConfig.projectId;
    if (payload.aud !== projectId) return null;
    if (payload.iss !== `https://securetoken.google.com/${projectId}`) return null;
    if (!payload.sub || payload.sub.length > 128) return null;
    // Allow 60s skew on exp and 300s skew on iat for container clock variance
    if (!payload.exp || payload.exp <= nowSec - 60) return null;
    if (!payload.iat || payload.iat > nowSec + 300) return null;
    if (payload.email_verified !== true) return null;

    return {
      uid: payload.sub,
      email: payload.email || '',
      emailVerified: true,
      name: payload.name,
      picture: payload.picture,
    };
  } catch {
    return null;
  }
}

export function extractFirebaseTokenFromHeaders(headers: Headers): string | null {
  // Prefer dedicated X-Firebase-Auth header so Cloud Run / IAP proxies never intercept or strip it
  const customToken = (headers.get('x-firebase-auth') || '').trim();
  if (customToken) {
    return customToken.startsWith('Bearer ') ? customToken.slice(7).trim() : customToken;
  }
  const authHeader = (headers.get('authorization') || '').trim();
  if (authHeader.startsWith('Bearer ')) {
    return authHeader.slice(7).trim() || null;
  }
  return null;
}

export async function verifyFirebaseRequest(
  req: NextRequest
): Promise<VerifiedFirebaseUser | null> {
  const token = extractFirebaseTokenFromHeaders(req.headers);
  return verifyFirebaseIdToken(token);
}
