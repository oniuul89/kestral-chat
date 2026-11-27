import fs from 'node:fs/promises';
import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { verifyFirebaseRequest } from '@/lib/firebase/verify-token';
import { isSafeInlineMimeType, resolveSafeStoragePath, sanitizeFileName } from '@/lib/security/guards';
import { getUploadsDir } from '@/lib/storage/uploads';

interface AttachmentMeta {
  id: string;
  uploaderId: string;
  conversationId: string;
  storagePath: string;
  fileName: string;
  mimeType: string;
  fileSize: number;
  durationMs: number | null;
  accessKey: string;
}

function keysEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  if (!/^[a-f0-9-]{8,64}$/i.test(id)) {
    return NextResponse.json({ error: 'Invalid attachment identifier' }, { status: 400 });
  }

  const uploadsDir = getUploadsDir();
  let meta: AttachmentMeta;
  try {
    const metaRaw = await fs.readFile(resolveSafeStoragePath(uploadsDir, `${id}.meta.json`), 'utf8');
    meta = JSON.parse(metaRaw) as AttachmentMeta;
  } catch {
    return NextResponse.json({ error: 'Attachment not found' }, { status: 404 });
  }

  const keyParam = req.nextUrl.searchParams.get('k') || '';
  const hasValidKey = Boolean(meta.accessKey && keyParam && keysEqual(keyParam, meta.accessKey));
  if (!hasValidKey) {
    const authedUser = await verifyFirebaseRequest(req);
    if (!authedUser) {
      return NextResponse.json({ error: 'Authentication or capability key required' }, { status: 401 });
    }
  }

  try {
    const filePath = resolveSafeStoragePath(uploadsDir, meta.storagePath);
    const data = await fs.readFile(filePath);
    const totalLength = data.length;
    const isInline = isSafeInlineMimeType(meta.mimeType);
    const download = req.nextUrl.searchParams.get('download') === '1';
    const headerFileName = sanitizeFileName(meta.fileName || 'attachment');
    const disposition = `${isInline && !download ? 'inline' : 'attachment'}; filename="${headerFileName}"`;

    // Support HTTP Range requests so HTML <audio> and media playback work reliably across browsers
    const rangeHeader = req.headers.get('range');
    if (rangeHeader && rangeHeader.startsWith('bytes=')) {
      const match = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader.trim());
      if (match) {
        const startStr = match[1];
        const endStr = match[2];
        let start = startStr ? Number.parseInt(startStr, 10) : 0;
        let end = endStr ? Number.parseInt(endStr, 10) : totalLength - 1;
        if (!startStr && endStr) {
          const suffixLen = Number.parseInt(endStr, 10);
          start = Math.max(0, totalLength - suffixLen);
          end = totalLength - 1;
        }
        if (
          !Number.isNaN(start) &&
          !Number.isNaN(end) &&
          start >= 0 &&
          start <= end &&
          end < totalLength
        ) {
          const chunk = data.subarray(start, end + 1);
          return new NextResponse(chunk, {
            status: 206,
            headers: {
              'Content-Type': meta.mimeType,
              'Content-Length': String(chunk.length),
              'Content-Range': `bytes ${start}-${end}/${totalLength}`,
              'Accept-Ranges': 'bytes',
              'Content-Disposition': disposition,
              'X-Content-Type-Options': 'nosniff',
              'Cache-Control': 'private, max-age=3600',
            },
          });
        }
      }
    }

    return new NextResponse(data, {
      status: 200,
      headers: {
        'Content-Type': meta.mimeType,
        'Content-Length': String(totalLength),
        'Accept-Ranges': 'bytes',
        'Content-Disposition': disposition,
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'private, max-age=3600',
      },
    });
  } catch {
    return NextResponse.json({ error: 'Attachment file missing on storage' }, { status: 404 });
  }
}
