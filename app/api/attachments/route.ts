import fs from 'node:fs/promises';
import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { verifyFirebaseRequest } from '@/lib/firebase/verify-token';
import {
  checkRateLimit,
  isAllowedAttachment,
  MAX_ATTACHMENT_BYTES,
  resolveAttachmentMimeType,
  resolveSafeStoragePath,
  sanitizeFileName,
} from '@/lib/security/guards';
import { getUploadsDir } from '@/lib/storage/uploads';

export async function POST(req: NextRequest) {
  const user = await verifyFirebaseRequest(req);
  if (!user) {
    return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
  }

  const rate = checkRateLimit(`attachment-upload:${user.uid}`, 60, 60_000);
  if (!rate.allowed) {
    return NextResponse.json(
      { error: `Too many uploads. Please retry in ${rate.retryAfterSeconds}s.` },
      { status: 429 }
    );
  }

  let formData: FormData;
  try {
    formData = await req.formData();
  } catch {
    return NextResponse.json({ error: 'Expected multipart form data' }, { status: 400 });
  }

  const file = formData.get('file');
  const conversationId = formData.get('conversationId');
  const durationRaw = formData.get('durationMs');

  if (!file || typeof file !== 'object' || !('arrayBuffer' in file)) {
    return NextResponse.json({ error: 'No file provided' }, { status: 400 });
  }
  if (typeof conversationId !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(conversationId)) {
    return NextResponse.json({ error: 'Valid conversationId is required' }, { status: 400 });
  }

  const rawName = 'name' in file && typeof file.name === 'string' && file.name ? file.name : 'attachment';
  const rawType = 'type' in file && typeof file.type === 'string' ? file.type : '';
  const fileSize = 'size' in file && typeof file.size === 'number' ? file.size : 0;

  if (fileSize <= 0 || fileSize > MAX_ATTACHMENT_BYTES) {
    return NextResponse.json(
      { error: `File size must be between 1 byte and ${Math.round(MAX_ATTACHMENT_BYTES / (1024 * 1024))} MB` },
      { status: 400 }
    );
  }

  if (!isAllowedAttachment(rawType, rawName)) {
    return NextResponse.json(
      { error: `This file type is not permitted for security reasons (${rawType || rawName}).` },
      { status: 400 }
    );
  }

  const id = crypto.randomUUID();
  const accessKey = crypto.randomBytes(24).toString('hex');
  const safeName = sanitizeFileName(rawName);
  const diskName = `${id}_${safeName}`;
  const mimeType = resolveAttachmentMimeType(rawType, safeName);

  const durationMs =
    typeof durationRaw === 'string' && durationRaw.trim() !== '' && !Number.isNaN(Number(durationRaw))
      ? Math.max(0, Math.round(Number(durationRaw)))
      : null;

  try {
    const uploadsDir = getUploadsDir();
    const diskPath = resolveSafeStoragePath(uploadsDir, diskName);
    const metaPath = resolveSafeStoragePath(uploadsDir, `${id}.meta.json`);
    const buffer = Buffer.from(await (file as Blob).arrayBuffer());
    await fs.writeFile(diskPath, buffer);
    await fs.writeFile(
      metaPath,
      JSON.stringify({
        id,
        uploaderId: user.uid,
        conversationId,
        storagePath: diskName,
        fileName: safeName,
        mimeType,
        fileSize: buffer.length,
        durationMs,
        accessKey,
        createdAt: new Date().toISOString(),
      })
    );

    return NextResponse.json(
      {
        attachment: {
          id,
          messageId: null,
          fileName: safeName,
          mimeType,
          fileSize: buffer.length,
          durationMs,
          url: `/api/attachments/${id}?k=${accessKey}`,
        },
      },
      { status: 201 }
    );
  } catch {
    return NextResponse.json(
      { error: 'Failed to store attachment on server. Please try again.' },
      { status: 500 }
    );
  }
}
