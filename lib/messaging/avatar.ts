import type { PublicProfile } from '@/types/messaging';

export const AVATAR_DATA_URL_MAX = 65_000;
export const MESSAGE_AVATAR_URL_MAX = 500;
export const MAX_AVATAR_UPLOAD_BYTES = 8 * 1024 * 1024; // 8 MB source image before client-side compression
export const AVATAR_CROP_VIEWPORT_SIZE = 260;
export const AVATAR_MIN_ZOOM = 1;
export const AVATAR_MAX_ZOOM = 3;

export type AvatarRotation = 0 | 90 | 180 | 270;

export interface AvatarCropTransform {
  zoom: number;
  offsetX: number;
  offsetY: number;
  rotation: AvatarRotation;
}

export const DEFAULT_AVATAR_CROP_TRANSFORM: AvatarCropTransform = {
  zoom: 1,
  offsetX: 0,
  offsetY: 0,
  rotation: 0,
};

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
 * Returns the visual width and height of an image after a quarter-turn rotation.
 */
export function getEffectiveImageDimensions(
  naturalWidth: number,
  naturalHeight: number,
  rotation: AvatarRotation
): { width: number; height: number } {
  const safeW = Math.max(1, Number.isFinite(naturalWidth) ? naturalWidth : 1);
  const safeH = Math.max(1, Number.isFinite(naturalHeight) ? naturalHeight : 1);
  if (rotation === 90 || rotation === 270) {
    return { width: safeH, height: safeW };
  }
  return { width: safeW, height: safeH };
}

/**
 * Computes the base scale so the rotated image fully covers the square crop viewport
 * at zoom = 1 without leaving any blank edges.
 */
export function computeCoverScale(
  effWidth: number,
  effHeight: number,
  viewportSize: number = AVATAR_CROP_VIEWPORT_SIZE
): number {
  const safeV = Math.max(1, Number.isFinite(viewportSize) ? viewportSize : AVATAR_CROP_VIEWPORT_SIZE);
  const safeW = Math.max(1, Number.isFinite(effWidth) ? effWidth : 1);
  const safeH = Math.max(1, Number.isFinite(effHeight) ? effHeight : 1);
  return Math.max(safeV / safeW, safeV / safeH);
}

/**
 * Clamps zoom to [AVATAR_MIN_ZOOM, AVATAR_MAX_ZOOM].
 */
export function clampAvatarZoom(zoom: number): number {
  if (!Number.isFinite(zoom)) return AVATAR_MIN_ZOOM;
  return Math.min(AVATAR_MAX_ZOOM, Math.max(AVATAR_MIN_ZOOM, zoom));
}

/**
 * Rotates clockwise by 90 degrees within {0, 90, 180, 270}.
 */
export function nextAvatarRotation(rotation: AvatarRotation): AvatarRotation {
  const next = (rotation + 90) % 360;
  if (next === 90 || next === 180 || next === 270) return next;
  return 0;
}

/**
 * Clamps pan offsets (offsetX, offsetY) inside the crop viewport so the image
 * can be positioned freely while never exposing empty borders inside the circle.
 */
export function clampAvatarCropTransform(params: {
  naturalWidth: number;
  naturalHeight: number;
  transform: AvatarCropTransform;
  viewportSize?: number;
}): AvatarCropTransform {
  const { naturalWidth, naturalHeight, transform, viewportSize = AVATAR_CROP_VIEWPORT_SIZE } = params;
  const safeV = Math.max(1, Number.isFinite(viewportSize) ? viewportSize : AVATAR_CROP_VIEWPORT_SIZE);
  const zoom = clampAvatarZoom(transform.zoom);
  const { width: effW, height: effH } = getEffectiveImageDimensions(
    naturalWidth,
    naturalHeight,
    transform.rotation
  );
  const baseScale = computeCoverScale(effW, effH, safeV);
  const renderedW = effW * baseScale * zoom;
  const renderedH = effH * baseScale * zoom;

  const maxOffsetX = Math.max(0, (renderedW - safeV) / 2);
  const maxOffsetY = Math.max(0, (renderedH - safeV) / 2);

  const rawX = Number.isFinite(transform.offsetX) ? transform.offsetX : 0;
  const rawY = Number.isFinite(transform.offsetY) ? transform.offsetY : 0;

  return {
    zoom,
    rotation: transform.rotation,
    offsetX: Math.min(maxOffsetX, Math.max(-maxOffsetX, rawX)),
    offsetY: Math.min(maxOffsetY, Math.max(-maxOffsetY, rawY)),
  };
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

function renderTransformedDataUrl(
  img: HTMLImageElement,
  transform: AvatarCropTransform,
  viewportSize: number,
  targetDim: number,
  mimeType: 'image/webp' | 'image/jpeg',
  quality: number
): string | null {
  const srcW = img.naturalWidth || img.width;
  const srcH = img.naturalHeight || img.height;
  if (!srcW || !srcH) return null;

  const clamped = clampAvatarCropTransform({
    naturalWidth: srcW,
    naturalHeight: srcH,
    transform,
    viewportSize,
  });
  const { width: effW, height: effH } = getEffectiveImageDimensions(srcW, srcH, clamped.rotation);
  const baseScale = computeCoverScale(effW, effH, viewportSize);
  const ratio = targetDim / viewportSize;

  const canvas = document.createElement('canvas');
  canvas.width = targetDim;
  canvas.height = targetDim;

  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, targetDim, targetDim);

  ctx.save();
  ctx.translate(
    targetDim / 2 + clamped.offsetX * ratio,
    targetDim / 2 + clamped.offsetY * ratio
  );
  ctx.scale(clamped.zoom * baseScale * ratio, clamped.zoom * baseScale * ratio);
  ctx.rotate((clamped.rotation * Math.PI) / 180);
  ctx.drawImage(img, -srcW / 2, -srcH / 2, srcW, srcH);
  ctx.restore();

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
 * Exports a user-positioned & zoomed avatar image to a compact Firestore-safe base64 data URL.
 */
export function exportCroppedAvatarFromImage(
  img: HTMLImageElement,
  transform: AvatarCropTransform = DEFAULT_AVATAR_CROP_TRANSFORM,
  viewportSize: number = AVATAR_CROP_VIEWPORT_SIZE
): string {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    throw new Error('Image processing is only available in the browser.');
  }

  const attempts: Array<{ dim: number; mime: 'image/webp' | 'image/jpeg'; quality: number }> = [
    { dim: 320, mime: 'image/webp', quality: 0.84 },
    { dim: 256, mime: 'image/webp', quality: 0.82 },
    { dim: 256, mime: 'image/jpeg', quality: 0.8 },
    { dim: 224, mime: 'image/jpeg', quality: 0.74 },
    { dim: 192, mime: 'image/jpeg', quality: 0.68 },
    { dim: 160, mime: 'image/jpeg', quality: 0.62 },
  ];

  const preferredTargetMax = 48_000;
  let smallestValid: string | null = null;

  for (const attempt of attempts) {
    const candidate = renderTransformedDataUrl(
      img,
      transform,
      viewportSize,
      attempt.dim,
      attempt.mime,
      attempt.quality
    );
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
}

/**
 * Browser-side avatar processor: validates, crops with optional user positioning/zoom/rotation,
 * and compresses any user photo into a compact base64 data URL (<= 48 KB typical, <= 65 KB cap).
 */
export async function processAvatarImageFile(
  file: File,
  transform: AvatarCropTransform = DEFAULT_AVATAR_CROP_TRANSFORM,
  viewportSize: number = AVATAR_CROP_VIEWPORT_SIZE
): Promise<string> {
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

    return exportCroppedAvatarFromImage(img, transform, viewportSize);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
