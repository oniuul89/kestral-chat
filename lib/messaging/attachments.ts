export const FS_ATTACHMENT_PREFIX = 'fs-att://';
export const MAX_INLINE_DATA_URL_BYTES = 320 * 1024; // 320 KB binary (~426 KB base64 data URL)
export const MAX_FIRESTORE_ATTACHMENT_BYTES = 9 * 1024 * 1024; // 9 MB
export const ATTACHMENT_CHUNK_BYTES = 450 * 1024; // 450 KB binary (~600 KB base64)
export const MAX_ATTACHMENT_CHUNKS = 20;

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
  '.mp4': 'video/mp4',
  '.mov': 'video/quicktime',
  '.m4v': 'video/mp4',
  '.mkv': 'video/x-matroska',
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

function getExtension(fileName: string): string {
  const clean = (fileName || '').trim();
  const lastDot = clean.lastIndexOf('.');
  if (lastDot <= 0 || lastDot === clean.length - 1) return '';
  return clean.slice(lastDot).toLowerCase();
}

export function sanitizeClientAttachmentName(name: string): string {
  const leaf = (name || 'attachment').replace(/\\/g, '/').split('/').pop() || 'attachment';
  const cleaned = leaf.replace(/[^a-zA-Z0-9._\-\s()]/g, '_').trim().replace(/^\.+/, '');
  return (cleaned || 'attachment').slice(0, 140);
}

export function resolveClientMimeType(rawMime: string, fileName: string): string {
  const baseRaw = (rawMime || '').split(';')[0].trim().toLowerCase();
  const normalized = MIME_ALIASES[baseRaw] ?? baseRaw;
  const ext = getExtension(fileName);

  if (!normalized || normalized === 'application/octet-stream') {
    if (ext && EXTENSION_MIME_MAP[ext]) {
      return EXTENSION_MIME_MAP[ext];
    }
    return 'application/octet-stream';
  }

  if (normalized === 'video/webm' && /^voice-note-/i.test(sanitizeClientAttachmentName(fileName))) {
    return 'audio/webm';
  }

  return normalized;
}

export function isClientAllowedAttachment(rawMime: string, fileName: string): boolean {
  const ext = getExtension(fileName);
  if (ext && BLOCKED_EXTENSIONS.has(ext)) return false;
  const baseRaw = (rawMime || '').split(';')[0].trim().toLowerCase();
  if (baseRaw && BLOCKED_MIME_TYPES.has(baseRaw)) return false;
  const resolved = resolveClientMimeType(rawMime, fileName);
  if (BLOCKED_MIME_TYPES.has(resolved)) return false;
  return true;
}

export function buildDataAttachmentUrl(mimeType: string, bytes: Uint8Array): string {
  const safeMime = (mimeType || 'application/octet-stream').split(';')[0].trim().toLowerCase();
  return `data:${safeMime};base64,${bytesToBase64(bytes)}`;
}

export function isDataAttachmentUrl(url: string | null | undefined): boolean {
  return Boolean(url && url.startsWith('data:'));
}

export function buildFirestoreAttachmentUrl(conversationId: string, attachmentId: string): string {
  return `${FS_ATTACHMENT_PREFIX}${conversationId}/${attachmentId}`;
}

export function parseFirestoreAttachmentUrl(
  url: string | null | undefined
): { conversationId: string; attachmentId: string } | null {
  if (!url || !url.startsWith(FS_ATTACHMENT_PREFIX)) return null;
  const rest = url.slice(FS_ATTACHMENT_PREFIX.length);
  const parts = rest.split('/');
  if (parts.length !== 2) return null;
  const [conversationId, attachmentId] = parts;
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(conversationId)) return null;
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(attachmentId)) return null;
  return { conversationId, attachmentId };
}

export function bytesToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('base64');
  }
  const chunkSize = 0x8000;
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    parts.push(String.fromCharCode(...slice));
  }
  return btoa(parts.join(''));
}

export function base64ToBytes(b64: string): Uint8Array {
  if (!b64) return new Uint8Array(0);
  if (typeof Buffer !== 'undefined') {
    const buf = Buffer.from(b64, 'base64');
    return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
  }
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

export function splitBytesIntoBase64Chunks(
  bytes: Uint8Array,
  chunkSize = ATTACHMENT_CHUNK_BYTES
): { inlineData: string; chunks: string[] } {
  if (bytes.length === 0) {
    return { inlineData: '', chunks: [] };
  }
  if (bytes.length <= chunkSize) {
    return { inlineData: bytesToBase64(bytes), chunks: [] };
  }
  const chunks: string[] = [];
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    const slice = bytes.subarray(offset, Math.min(offset + chunkSize, bytes.length));
    chunks.push(bytesToBase64(slice));
  }
  return { inlineData: '', chunks };
}

export function reassembleBase64Chunks(inlineData: string, chunks: string[]): Uint8Array {
  if (inlineData) {
    return base64ToBytes(inlineData);
  }
  if (chunks.length === 0) {
    return new Uint8Array(0);
  }
  const decoded = chunks.map((c) => base64ToBytes(c));
  const totalLen = decoded.reduce((sum, arr) => sum + arr.length, 0);
  const merged = new Uint8Array(totalLen);
  let offset = 0;
  for (const part of decoded) {
    merged.set(part, offset);
    offset += part.length;
  }
  return merged;
}
