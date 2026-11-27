import type { PublicProfile } from '@/types/messaging';

export const AVATAR_DATA_URL_MAX = 65_000;
export const MESSAGE_AVATAR_URL_MAX = 500;
export const MAX_AVATAR_UPLOAD_BYTES = 8 * 1024 * 1024; // 8 MB source image before client-side compression

const ALLOWED_AVATAR_MIMES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/pjpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/avif',
]);

const ALLOWED_AVATAR_EXTENSIONS = new Set([
  '.jpg',
  '.jpeg',
  '.jfif',
  '.png',
  '.webp',
  '.gif',
  '.avif',
]);

const BLOCKED_AVATAR_MIMES = new Set([
  'image/svg+xml',
  'text/html',
  'application/xhtml+xml',
]);

export interface AvatarFileLike {
  type?: string;
  name?: string;
  size?: number;
}

/**
 * Validates a user-selected avatar file prior to client-side resizing/compression.
 * Returns null when valid, or a clear user-facing error message otherwise.
 */
export function validateAvatarFileInput(file: AvatarFileLike | null | undefined): string | null {
  if (!file) return 'Please choose an image file.';

  const size = typeof file.size === 'number' ? file.size : 0;
  if (size <= 0) return 'Selected image file is empty.';
  if (size > MAX_AVATAR_UPLOAD_BYTES) {
    return 'Image is too large. Please choose a photo under 8 MB.';
  }

  const rawType = (file.type || '').split(';')[0].trim().toLowerCase();
  const rawName = (file.name || '').trim().toLowerCase();
  const dotIdx = rawName.lastIndexOf('.');
  const ext = dotIdx > 0 ? rawName.slice(dotIdx) : '';

  if (rawType && BLOCKED_AVATAR_MIMES.has(rawType)) {
    return 'SVG and HTML files are not allowed for profile photos.';
  }
  if (ext === '.svg' || ext === '.svgz' || ext === '.html' || ext === '.htm') {
    return 'SVG and HTML files are not allowed for profile photos.';
  }

  const mimeOk = Boolean(rawType && ALLOWED_AVATAR_MIMES.has(rawType));
  const extOk = Boolean(ext && ALLOWED_AVATAR_EXTENSIONS.has(ext));

  if (!mimeOk && !extOk) {
    return 'Please choose a JPG, PNG, WebP, AVIF, or GIF image.';
  }

  return null;
}

/**
 * Computes a centered square crop rectangle so portrait and landscape photos
 * render cleanly in circular avatars without distortion.
 */
export function computeSquareCropRect(
  width: number,
  height: number
): { sx: number; sy: number; size: number } {
  const safeW = Math.max(1, Math.floor(Number.isFinite(width) ? width : 1));
  const safeH = Math.max(1, Math.floor(Number.isFinite(height) ? height : 1));
  const size = Math.min(safeW, safeH);
  const sx = Math.floor((safeW - size) / 2);
  const sy = Math.floor((safeH - size) / 2);
  return { sx, sy, size };
}

/**
 * Validates whether an avatar URL is safe to store and render inside an <img> tag.
 * Accepts empty string, https:// URLs, relative /api/profile/avatar/ URLs, and
 * compact raster data:image/(jpeg|png|webp|gif);base64,... URLs within Firestore limits.
 */
export function isSafeAvatarUrl(url: string | null | undefined): boolean {
  if (!url) return true;
  const trimmed = url.trim();
  if (!trimmed) return true;
  if (trimmed.length > AVATAR_DATA_URL_MAX) return false;
  if (/^https:\/\/\S+$/i.test(trimmed)) return true;
  if (/^\/api\/profile\/avatar\/[a-zA-Z0-9._-]+$/i.test(trimmed)) return true;
  if (/^data:image\/(jpeg|png|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(trimmed)) {
    return true;
  }
  return false;
}

/**
 * Produces a lightweight avatar reference for per-message and call-signal documents.
 * Inline data: URLs are omitted from message documents (resolved live from member/user
 * profiles instead) so chat history never duplicates image bytes across messages.
 */
export function compactAvatarUrlForMessage(url: string | null | undefined): string {
  const trimmed = (url ?? '').trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('data:')) return '';
  if (trimmed.length > MESSAGE_AVATAR_URL_MAX) return '';
  return trimmed;
}

/**
 * Merges saved contacts, recent DM peers, and discoverable directory users into a
 * single deduplicated list for group participant pickers, excluding the current user
 * and any excluded user IDs (e.g., existing group members).
 */
export function mergeGroupCandidates(params: {
  currentUserId: string;
  contacts: PublicProfile[];
  recentPeers: PublicProfile[];
  directoryUsers: PublicProfile[];
  excludeIds?: Set<string>;
  searchQuery?: string;
}): PublicProfile[] {
  const { currentUserId, contacts, recentPeers, directoryUsers, excludeIds, searchQuery = '' } = params;
  const seen = new Set<string>();
  const combined: PublicProfile[] = [];

  const pushUnique = (list: PublicProfile[]) => {
    for (const u of list) {
      if (!u || !u.id) continue;
      if (u.id === currentUserId) continue;
      if (excludeIds?.has(u.id)) continue;
      if (seen.has(u.id)) continue;
      seen.add(u.id);
      combined.push(u);
    }
  };

  pushUnique(contacts);
  pushUnique(recentPeers);
  pushUnique(directoryUsers);

  const q = searchQuery.trim().toLowerCase().replace(/^@/, '');
  if (!q) return combined;

  return combined.filter(
    (u) =>
      u.displayName.toLowerCase().includes(q) ||
      u.username.toLowerCase().includes(q)
  );
}

function renderCroppedDataUrl(
  img: HTMLImageElement,
  targetDim: number,
  mimeType: 'image/webp' | 'image/jpeg',
  quality: number
): string | null {
  const srcW = img.naturalWidth || img.width;
  const srcH = img.naturalHeight || img.height;
  if (!srcW || !srcH) return null;

  const { sx, sy, size } = computeSquareCropRect(srcW, srcH);
  const canvas = document.createElement('canvas');
  canvas.width = targetDim;
  canvas.height = targetDim;

  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, targetDim, targetDim);
  ctx.drawImage(img, sx, sy, size, size, 0, 0, targetDim, targetDim);

  try {
    const dataUrl = canvas.toDataURL(mimeType, quality);
    if (!dataUrl.startsWith(`data:${mimeType};base64,`)) {
      return null;
    }
    return dataUrl;
  } catch {
    return null;
  }
}

/**
 * Browser-side avatar processor: validates, center-crops to square, and compresses
 * any user photo into a compact base64 data URL (<= 48 KB typical, <= 65 KB hard cap)
 * so profile & group pictures persist directly in Firestore and work reliably on
 * Vercel, AI Studio, and mobile devices with zero server filesystem dependency.
 */
export async function processAvatarImageFile(file: File): Promise<string> {
  const validationErr = validateAvatarFileInput(file);
  if (validationErr) {
    throw new Error(validationErr);
  }
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    throw new Error('Image processing is only available in the browser.');
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not read that image file. Try another photo.'));
      el.src = objectUrl;
    });

    const attempts: Array<{ dim: number; mime: 'image/webp' | 'image/jpeg'; quality: number }> = [
      { dim: 256, mime: 'image/webp', quality: 0.82 },
      { dim: 256, mime: 'image/jpeg', quality: 0.8 },
      { dim: 224, mime: 'image/jpeg', quality: 0.74 },
      { dim: 192, mime: 'image/jpeg', quality: 0.68 },
      { dim: 160, mime: 'image/jpeg', quality: 0.62 },
    ];

    const preferredTargetMax = 48_000;
    let smallestValid: string | null = null;

    for (const attempt of attempts) {
      const candidate = renderCroppedDataUrl(img, attempt.dim, attempt.mime, attempt.quality);
      if (!candidate) continue;
      if (candidate.length <= preferredTargetMax && isSafeAvatarUrl(candidate)) {
        return candidate;
      }
      if (
        candidate.length <= AVATAR_DATA_URL_MAX &&
        isSafeAvatarUrl(candidate) &&
        (!smallestValid || candidate.length < smallestValid.length)
      ) {
        smallestValid = candidate;
      }
    }

    if (smallestValid) {
      return smallestValid;
    }

    throw new Error('Photo could not be compressed small enough. Please choose a simpler image.');
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
