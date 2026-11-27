import fs from 'node:fs/promises';
import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { verifyFirebaseRequest } from '@/lib/firebase/verify-token';
import {
  resolveAttachmentMimeType,
  resolveSafeStoragePath,
  sanitizeFileName,
} from '@/lib/security/guards';
import { getUploadsDir } from '@/lib/storage/uploads';

const AVATAR_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif']);
const MAX_AVATAR_BYTES = 4 * 1024 * 1024;

export async function POST(req: NextRequest) {
  const user = await verifyFirebaseRequest(req);
  if (!user) {
    return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
  }

  let formData: FormData;
  try {
    formData = await req.formData();
  } catch {
    return NextResponse.json({ error: 'Expected multipart form data' }, { status: 400 });
  }

  const file = formData.get('file');
  if (!file || typeof file !== 'object' || !('arrayBuffer' in file)) {
    return NextResponse.json({ error: 'No image provided' }, { status: 400 });
  }
  const fileSize = 'size' in file && typeof file.size === 'number' ? file.size : 0;
  if (fileSize <= 0 || fileSize > MAX_AVATAR_BYTES) {
    return NextResponse.json({ error: 'Avatar must be 4 MB or smaller' }, { status: 400 });
  }
  const rawName = 'name' in file && typeof file.name === 'string' ? file.name : 'avatar.jpg';
  const rawType = 'type' in file && typeof file.type === 'string' ? file.type : '';
  const mime = resolveAttachmentMimeType(rawType, rawName);
  if (!AVATAR_MIMES.has(mime)) {
    return NextResponse.json({ error: 'Avatar must be PNG, JPEG, WebP, AVIF, or GIF' }, { status: 400 });
  }

  const ext =
    mime === 'image/png'
      ? 'png'
      : mime === 'image/webp'
        ? 'webp'
        : mime === 'image/gif'
          ? 'gif'
          : mime === 'image/avif'
            ? 'avif'
            : 'jpg';
  const fileKey = `avatar_${crypto.randomUUID()}.${ext}`;
  const target = resolveSafeStoragePath(getUploadsDir(), sanitizeFileName(fileKey));
  await fs.writeFile(target, Buffer.from(await (file as Blob).arrayBuffer()));

  return NextResponse.json({ avatarUrl: `/api/profile/avatar/${fileKey}` }, { status: 201 });
}
