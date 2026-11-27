import path from 'node:path';

export const MAX_ATTACHMENT_BYTES = 15 * 1024 * 1024; // 15 MB

const BLOCKED_EXTENSIONS = new Set([
  '.html',
  '.htm',
  '.xhtml',
  '.svg',
  '.svgz',
  '.js',
  '.mjs',
  '.cjs',
  '.jsx',
  '.exe',
  '.bat',
  '.cmd',
  '.com',
  '.msi',
  '.dll',
  '.scr',
  '.vbs',
  '.vbe',
  '.wsf',
  '.ps1',
  '.sh',
  '.bash',
  '.zsh',
  '.php',
  '.phtml',
  '.jsp',
  '.asp',
  '.aspx',
  '.jar',
  '.app',
  '.dmg',
]);

const BLOCKED_MIME_TYPES = new Set([
  'text/html',
  'application/xhtml+xml',
  'image/svg+xml',
  'application/javascript',
  'text/javascript',
  'application/x-javascript',
  'application/ecmascript',
  'application/x-msdownload',
  'application/x-msdos-program',
  'application/x-sh',
  'application/x-csh',
  'application/x-php',
  'text/x-php',
]);

const EXTENSION_MIME_MAP: Record<string, string> = {
  // Images
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.jfif': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.avif': 'image/avif',
  '.bmp': 'image/bmp',
  '.heic': 'image/heic',
  '.heif': 'image/heif',
  // Audio
  '.webm': 'audio/webm',
  '.ogg': 'audio/ogg',
  '.oga': 'audio/ogg',
  '.opus': 'audio/opus',
  '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
  '.wav': 'audio/wav',
  '.flac': 'audio/flac',
  '.amr': 'audio/amr',
  '.3gp': 'audio/3gpp',
  // Video
  '.mp4': 'video/mp4',
  '.mov': 'video/quicktime',
  '.m4v': 'video/mp4',
  '.mkv': 'video/x-matroska',
  // Documents & Text
  '.pdf': 'application/pdf',
  '.txt': 'text/plain',
  '.text': 'text/plain',
  '.log': 'text/plain',
  '.md': 'text/markdown',
  '.markdown': 'text/markdown',
  '.csv': 'text/csv',
  '.tsv': 'text/tab-separated-values',
  '.json': 'application/json',
  '.xml': 'application/xml',
  '.yaml': 'text/yaml',
  '.yml': 'text/yaml',
  '.rtf': 'application/rtf',
  '.doc': 'application/msword',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.xls': 'application/vnd.ms-excel',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.ppt': 'application/vnd.ms-powerpoint',
  '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  '.odt': 'application/vnd.oasis.opendocument.text',
  '.ods': 'application/vnd.oasis.opendocument.spreadsheet',
  '.odp': 'application/vnd.oasis.opendocument.presentation',
  // Archives
  '.zip': 'application/zip',
  '.gz': 'application/gzip',
  '.tar': 'application/x-tar',
  '.7z': 'application/x-7z-compressed',
  '.rar': 'application/vnd.rar',
};

const MIME_ALIASES: Record<string, string> = {
  'audio/mp3': 'audio/mpeg',
  'audio/x-mpeg': 'audio/mpeg',
  'audio/x-m4a': 'audio/mp4',
  'audio/m4a': 'audio/mp4',
  'audio/x-wav': 'audio/wav',
  'audio/wave': 'audio/wav',
  'image/jpg': 'image/jpeg',
  'image/pjpeg': 'image/jpeg',
  'application/x-zip-compressed': 'application/zip',
  'application/x-zip': 'application/zip',
  'application/x-rar-compressed': 'application/vnd.rar',
};

export const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/avif',
  'image/bmp',
  'image/heic',
  'image/heif',
  'audio/webm',
  'audio/ogg',
  'audio/opus',
  'audio/mp4',
  'audio/mpeg',
  'audio/wav',
  'audio/aac',
  'audio/flac',
  'audio/amr',
  'audio/3gpp',
  'video/mp4',
  'video/webm',
  'video/quicktime',
  'video/x-matroska',
  'application/pdf',
  'text/plain',
  'text/markdown',
  'text/csv',
  'text/tab-separated-values',
  'text/yaml',
  'application/json',
  'application/xml',
  'text/xml',
  'application/rtf',
  'application/zip',
  'application/gzip',
  'application/x-tar',
  'application/x-7z-compressed',
  'application/vnd.rar',
  'application/msword',
  'application/vnd.ms-excel',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'application/vnd.oasis.opendocument.text',
  'application/vnd.oasis.opendocument.spreadsheet',
  'application/vnd.oasis.opendocument.presentation',
  'application/octet-stream',
]);

const SAFE_INLINE_IMAGE_MIMES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/avif',
  'image/bmp',
]);

export function resolveAttachmentMimeType(rawMime: string, fileName: string): string {
  const baseRaw = (rawMime || '').split(';')[0].trim().toLowerCase();
  const normalized = MIME_ALIASES[baseRaw] ?? baseRaw;
  const ext = path.extname(fileName || '').toLowerCase();

  // Prefer extension inference when browser omits MIME or sends generic octet-stream
  if (!normalized || normalized === 'application/octet-stream') {
    if (ext && EXTENSION_MIME_MAP[ext]) {
      return EXTENSION_MIME_MAP[ext];
    }
    return 'application/octet-stream';
  }

  // Some browsers label recorded audio-only webm clips as video/webm; keep audio if filename is voice-note
  if (normalized === 'video/webm' && /^voice-note-/i.test(path.basename(fileName || ''))) {
    return 'audio/webm';
  }

  return normalized;
}

export function isAllowedAttachment(rawMime: string, fileName: string): boolean {
  const ext = path.extname(fileName || '').toLowerCase();
  if (ext && BLOCKED_EXTENSIONS.has(ext)) {
    return false;
  }
  const baseRaw = (rawMime || '').split(';')[0].trim().toLowerCase();
  if (baseRaw && BLOCKED_MIME_TYPES.has(baseRaw)) {
    return false;
  }
  const resolved = resolveAttachmentMimeType(rawMime, fileName);
  if (BLOCKED_MIME_TYPES.has(resolved)) {
    return false;
  }
  if (ALLOWED_MIME_TYPES.has(resolved)) {
    return true;
  }
  // Allow other safe text/image/audio subtypes (excluding blocked active types already filtered above)
  if (resolved.startsWith('text/') || resolved.startsWith('audio/') || resolved.startsWith('image/')) {
    return true;
  }
  return false;
}

export function isAllowedMimeType(mimeType: string): boolean {
  return isAllowedAttachment(mimeType, '');
}

export function isSafeInlineMimeType(mimeType: string): boolean {
  const base = (mimeType || '').split(';')[0].trim().toLowerCase();
  if (SAFE_INLINE_IMAGE_MIMES.has(base)) return true;
  if (base.startsWith('audio/')) return true;
  return false;
}

export function sanitizeFileName(name: string, maxLength = 120): string {
  const base = path.basename(name || 'attachment').replace(/[^a-zA-Z0-9._-]/g, '_');
  const trimmed = base.replace(/^\.+/, '') || 'attachment';
  return trimmed.slice(0, maxLength) || 'attachment';
}

export function resolveSafeStoragePath(baseDir: string, relativeName: string): string {
  const resolvedBase = path.resolve(baseDir);
  const safeName = sanitizeFileName(relativeName, 200);
  const resolvedTarget = path.resolve(resolvedBase, safeName);
  if (!resolvedTarget.startsWith(resolvedBase + path.sep)) {
    throw new Error('Invalid storage path');
  }
  return resolvedTarget;
}

export function sanitizeMessageText(input: string): string {
  // Strip null bytes and normalize line endings; React JSX handles HTML escaping safely.
  return input.replace(/\0/g, '').replace(/\r\n/g, '\n');
}

interface RateBucket {
  count: number;
  resetAt: number;
}

const rateBuckets = new Map<string, RateBucket>();

export function checkRateLimit(
  key: string,
  maxRequests: number,
  windowMs: number
): { allowed: boolean; retryAfterSeconds: number } {
  const now = Date.now();
  const existing = rateBuckets.get(key);
  if (!existing || existing.resetAt <= now) {
    rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
    return { allowed: true, retryAfterSeconds: 0 };
  }
  if (existing.count >= maxRequests) {
    return {
      allowed: false,
      retryAfterSeconds: Math.max(1, Math.ceil((existing.resetAt - now) / 1000)),
    };
  }
  existing.count += 1;
  return { allowed: true, retryAfterSeconds: 0 };
}
