import fs from 'node:fs/promises';
import { NextRequest, NextResponse } from 'next/server';
import { resolveSafeStoragePath } from '@/lib/security/guards';
import { getUploadsDir } from '@/lib/storage/uploads';

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  if (!/^avatar_[a-f0-9-]+\.(png|jpg|webp|gif)$/.test(id)) {
    return NextResponse.json({ error: 'Invalid avatar identifier' }, { status: 400 });
  }

  try {
    const filePath = resolveSafeStoragePath(getUploadsDir(), id);
    const data = await fs.readFile(filePath);
    const ext = id.split('.').pop();
    const contentType =
      ext === 'png'
        ? 'image/png'
        : ext === 'webp'
          ? 'image/webp'
          : ext === 'gif'
            ? 'image/gif'
            : 'image/jpeg';
    return new NextResponse(data, {
      status: 200,
      headers: {
        'Content-Type': contentType,
        'Cache-Control': 'public, max-age=86400',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch {
    return NextResponse.json({ error: 'Avatar not found' }, { status: 404 });
  }
}
