import {
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
} from 'firebase/firestore';
import { db } from './client';
import {
  ATTACHMENT_CACHE_NAME,
  buildAttachmentCacheRequestKey,
} from './read-optimization';
import {
  base64ToBytes,
  buildDataAttachmentUrl,
  buildFirestoreAttachmentUrl,
  isClientAllowedAttachment,
  isDataAttachmentUrl,
  MAX_ATTACHMENT_CHUNKS,
  MAX_FIRESTORE_ATTACHMENT_BYTES,
  MAX_INLINE_DATA_URL_BYTES,
  parseFirestoreAttachmentUrl,
  reassembleBase64Chunks,
  resolveClientMimeType,
  sanitizeClientAttachmentName,
  splitBytesIntoBase64Chunks,
} from '@/lib/messaging/attachments';
import type { AttachmentItem } from '@/types/messaging';

const resolvedBlobUrlCache = new Map<string, string>();
const inFlightLoads = new Map<string, Promise<string>>();

async function readPersistentAttachmentBlob(url: string): Promise<Blob | null> {
  if (typeof window === 'undefined' || !('caches' in window)) return null;
  const cacheKey = buildAttachmentCacheRequestKey(url);
  if (!cacheKey) return null;
  try {
    const cache = await window.caches.open(ATTACHMENT_CACHE_NAME);
    const response = await cache.match(cacheKey);
    if (!response) return null;
    return await response.blob();
  } catch {
    return null;
  }
}

async function writePersistentAttachmentBlob(
  url: string,
  blob: Blob,
  mimeType: string
): Promise<void> {
  if (typeof window === 'undefined' || !('caches' in window)) return;
  const cacheKey = buildAttachmentCacheRequestKey(url);
  if (!cacheKey) return;
  try {
    const cache = await window.caches.open(ATTACHMENT_CACHE_NAME);
    const response = new Response(blob, {
      headers: {
        'Content-Type': mimeType || blob.type || 'application/octet-stream',
        'Cache-Control': 'public, max-age=31536000, immutable',
      },
    });
    await cache.put(cacheKey, response);
  } catch {
    // Ignore storage quota or private-mode restrictions
  }
}

const RASTER_OPTIMIZE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const IMAGE_OPTIMIZE_THRESHOLD_BYTES = 140 * 1024;
const IMAGE_PASS1_MAX_DIM = 1280;
const IMAGE_PASS2_MAX_DIM = 960;

export function getCachedAttachmentUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  return resolvedBlobUrlCache.get(url) ?? null;
}

export function primeAttachmentBlobUrl(url: string, blob: Blob): string {
  const existing = resolvedBlobUrlCache.get(url);
  if (existing) return existing;
  const objectUrl = URL.createObjectURL(blob);
  resolvedBlobUrlCache.set(url, objectUrl);
  void writePersistentAttachmentBlob(url, blob, blob.type);
  return objectUrl;
}

export function dataUrlToBlobUrl(dataUrl: string, fallbackMimeType?: string): string {
  const existing = resolvedBlobUrlCache.get(dataUrl);
  if (existing) return existing;

  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx < 0) return dataUrl;

  const header = dataUrl.slice(0, commaIdx);
  const b64 = dataUrl.slice(commaIdx + 1);
  const mimeMatch = /^data:([^;,]+)/i.exec(header);
  const mimeType = mimeMatch?.[1] || fallbackMimeType || 'application/octet-stream';

  try {
    const bytes = base64ToBytes(b64);
    const blob = new Blob([bytes.slice()], { type: mimeType });
    return primeAttachmentBlobUrl(dataUrl, blob);
  } catch {
    return dataUrl;
  }
}

async function compressCanvasImage(
  img: HTMLImageElement,
  maxDimension: number,
  outType: string,
  quality: number
): Promise<Blob | null> {
  const srcWidth = img.naturalWidth || img.width;
  const srcHeight = img.naturalHeight || img.height;
  if (!srcWidth || !srcHeight) return null;

  const scale = Math.min(1, maxDimension / Math.max(srcWidth, srcHeight));
  const targetWidth = Math.max(1, Math.round(srcWidth * scale));
  const targetHeight = Math.max(1, Math.round(srcHeight * scale));

  const canvas = document.createElement('canvas');
  canvas.width = targetWidth;
  canvas.height = targetHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.drawImage(img, 0, 0, targetWidth, targetHeight);

  return new Promise<Blob | null>((resolve) => {
    canvas.toBlob((result) => resolve(result), outType, quality);
  });
}

async function optimizeImageIfNeeded(
  file: File,
  mimeType: string,
  targetInlineBytes: number
): Promise<{ blob: Blob; mimeType: string }> {
  if (
    typeof window === 'undefined' ||
    typeof document === 'undefined' ||
    !RASTER_OPTIMIZE_TYPES.has(mimeType) ||
    file.size <= IMAGE_OPTIMIZE_THRESHOLD_BYTES
  ) {
    return { blob: file, mimeType };
  }

  let objectUrl: string | null = null;
  try {
    objectUrl = URL.createObjectURL(file);
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Image decode failed'));
      el.src = objectUrl!;
    });

    const outType = mimeType === 'image/png' ? 'image/webp' : 'image/jpeg';
    let bestBlob: Blob = file;
    let bestMime = mimeType;

    const pass1 = await compressCanvasImage(img, IMAGE_PASS1_MAX_DIM, outType, 0.8);
    if (pass1 && pass1.size > 0 && pass1.size < bestBlob.size) {
      bestBlob = pass1;
      bestMime = pass1.type || outType;
    }

    // If still above the universal inline budget, run a gentle second pass so phone
    // photos still fit inline and render instantly for every recipient.
    if (bestBlob.size > targetInlineBytes) {
      const pass2 = await compressCanvasImage(img, IMAGE_PASS2_MAX_DIM, 'image/jpeg', 0.72);
      if (pass2 && pass2.size > 0 && pass2.size < bestBlob.size) {
        bestBlob = pass2;
        bestMime = pass2.type || 'image/jpeg';
      }
    }

    return { blob: bestBlob, mimeType: bestMime };
  } catch {
    return { blob: file, mimeType };
  } finally {
    if (objectUrl) {
      URL.revokeObjectURL(objectUrl);
    }
  }
}

async function storeAttachmentBytesInConversation(params: {
  conversationId: string;
  uploaderId: string;
  fileName: string;
  mimeType: string;
  bytes: Uint8Array;
  durationMs: number | null;
  maxInlineBytes?: number;
  onProgress?: (pct: number) => void;
}): Promise<AttachmentItem> {
  const {
    conversationId,
    uploaderId,
    fileName,
    mimeType,
    bytes,
    durationMs,
    maxInlineBytes = MAX_INLINE_DATA_URL_BYTES,
    onProgress,
  } = params;

  if (bytes.length === 0) {
    throw new Error('This file is empty and cannot be sent.');
  }
  if (bytes.length > MAX_FIRESTORE_ATTACHMENT_BYTES) {
    throw new Error('File is too large. Maximum attachment size is 9 MB.');
  }

  const attachmentId =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `att-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

  const normalizedDuration =
    typeof durationMs === 'number' && Number.isFinite(durationMs) && durationMs >= 0
      ? Math.min(Math.round(durationMs), 3600000)
      : null;

  // Fast universal path: images, voice notes, and small files <= maxInlineBytes
  // embed directly as standard RFC data: URLs so they render/play natively on
  // EVERY browser, tab, and deployment (ais-dev & ais-pre) with 0 extra reads.
  if (bytes.length <= maxInlineBytes) {
    onProgress?.(85);
    const dataUrl = buildDataAttachmentUrl(mimeType, bytes);
    primeAttachmentBlobUrl(dataUrl, new Blob([bytes.slice()], { type: mimeType }));
    onProgress?.(100);
    return {
      id: attachmentId,
      messageId: null,
      fileName,
      mimeType,
      fileSize: bytes.length,
      durationMs: normalizedDuration,
      url: dataUrl,
    };
  }

  const { inlineData, chunks } = splitBytesIntoBase64Chunks(bytes);
  if (chunks.length > MAX_ATTACHMENT_CHUNKS) {
    throw new Error('File is too large. Maximum attachment size is 9 MB.');
  }

  // Write chunks first so the parent attachment document is only visible once every chunk exists.
  if (chunks.length > 0) {
    let completed = 0;
    await Promise.all(
      chunks.map(async (chunkData, index) => {
        const chunkRef = doc(
          db,
          'conversations',
          conversationId,
          'attachments',
          attachmentId,
          'chunks',
          String(index)
        );
        await setDoc(chunkRef, {
          attachmentId,
          uploaderId,
          index,
          data: chunkData,
          createdAt: serverTimestamp(),
        });
        completed += 1;
        onProgress?.(30 + Math.round((completed / chunks.length) * 58));
      })
    );
  } else {
    onProgress?.(65);
  }

  const attRef = doc(db, 'conversations', conversationId, 'attachments', attachmentId);
  await setDoc(attRef, {
    id: attachmentId,
    conversationId,
    uploaderId,
    fileName: fileName.slice(0, 160),
    mimeType: mimeType.slice(0, 128),
    fileSize: bytes.length,
    durationMs: normalizedDuration,
    chunkCount: chunks.length,
    inlineData,
    createdAt: serverTimestamp(),
  });

  onProgress?.(100);

  const url = buildFirestoreAttachmentUrl(conversationId, attachmentId);
  primeAttachmentBlobUrl(url, new Blob([bytes.slice()], { type: mimeType }));

  return {
    id: attachmentId,
    messageId: null,
    fileName,
    mimeType,
    fileSize: bytes.length,
    durationMs: normalizedDuration,
    url,
  };
}

export async function uploadConversationAttachment(params: {
  conversationId: string;
  uploaderId: string;
  file: File;
  durationMs?: number | null;
  maxInlineBytes?: number;
  onProgress?: (pct: number) => void;
}): Promise<AttachmentItem> {
  const {
    conversationId,
    uploaderId,
    file,
    durationMs = null,
    maxInlineBytes = MAX_INLINE_DATA_URL_BYTES,
    onProgress,
  } = params;

  const cleanName = sanitizeClientAttachmentName(file.name || 'attachment');
  const initialMime = resolveClientMimeType(file.type, cleanName);

  if (!isClientAllowedAttachment(file.type, cleanName)) {
    throw new Error('This file type is blocked for security reasons.');
  }
  if (file.size === 0) {
    throw new Error('This file is empty and cannot be sent.');
  }

  onProgress?.(10);
  const { blob, mimeType } = await optimizeImageIfNeeded(file, initialMime, maxInlineBytes);

  onProgress?.(22);
  const buffer = await blob.arrayBuffer();
  const bytes = new Uint8Array(buffer);

  return storeAttachmentBytesInConversation({
    conversationId,
    uploaderId,
    fileName: cleanName,
    mimeType,
    bytes,
    durationMs,
    maxInlineBytes,
    onProgress,
  });
}

async function fetchFirestoreAttachmentBytes(
  url: string,
  fallbackMimeType?: string
): Promise<{ bytes: Uint8Array; mimeType: string }> {
  const parsed = parseFirestoreAttachmentUrl(url);
  if (!parsed) {
    throw new Error('Invalid attachment reference');
  }

  const { conversationId, attachmentId } = parsed;
  const attRef = doc(db, 'conversations', conversationId, 'attachments', attachmentId);
  const snap = await getDoc(attRef);

  if (!snap.exists()) {
    throw new Error('Attachment is no longer available');
  }

  const data = snap.data() as Record<string, unknown>;
  const mimeType =
    (typeof data.mimeType === 'string' && data.mimeType.trim()) ||
    fallbackMimeType ||
    'application/octet-stream';
  const inlineData = typeof data.inlineData === 'string' ? data.inlineData : '';
  const chunkCount = typeof data.chunkCount === 'number' ? data.chunkCount : 0;

  if (inlineData) {
    return {
      bytes: reassembleBase64Chunks(inlineData, []),
      mimeType,
    };
  }

  if (chunkCount <= 0 || chunkCount > MAX_ATTACHMENT_CHUNKS) {
    throw new Error('Attachment data is incomplete');
  }

  const chunkSnaps = await Promise.all(
    Array.from({ length: chunkCount }, (_, index) =>
      getDoc(
        doc(
          db,
          'conversations',
          conversationId,
          'attachments',
          attachmentId,
          'chunks',
          String(index)
        )
      )
    )
  );

  const chunks: string[] = [];
  for (const chunkSnap of chunkSnaps) {
    if (!chunkSnap.exists()) {
      throw new Error('Attachment chunk is missing');
    }
    const chunkData = chunkSnap.data() as Record<string, unknown>;
    if (typeof chunkData.data !== 'string' || !chunkData.data) {
      throw new Error('Attachment chunk is corrupted');
    }
    chunks.push(chunkData.data);
  }

  return {
    bytes: reassembleBase64Chunks('', chunks),
    mimeType,
  };
}

export async function loadFirestoreAttachment(
  url: string,
  fallbackMimeType?: string
): Promise<string> {
  if (isDataAttachmentUrl(url)) {
    return dataUrlToBlobUrl(url, fallbackMimeType);
  }
  if (!parseFirestoreAttachmentUrl(url)) {
    return url;
  }

  const cached = resolvedBlobUrlCache.get(url);
  if (cached) return cached;

  const existingLoad = inFlightLoads.get(url);
  if (existingLoad) return existingLoad;

  const loadPromise = readPersistentAttachmentBlob(url)
    .then(async (diskBlob) => {
      if (diskBlob && diskBlob.size > 0) {
        const objectUrl = URL.createObjectURL(diskBlob);
        resolvedBlobUrlCache.set(url, objectUrl);
        return objectUrl;
      }
      const { bytes, mimeType } = await fetchFirestoreAttachmentBytes(url, fallbackMimeType);
      const blob = new Blob([bytes.slice()], { type: mimeType });
      return primeAttachmentBlobUrl(url, blob);
    })
    .catch((err) => {
      inFlightLoads.delete(url);
      throw err;
    });

  inFlightLoads.set(url, loadPromise);
  return loadPromise;
}

export async function copyFirestoreAttachmentToConversation(
  attachment: AttachmentItem,
  targetConversationId: string,
  uploaderId: string
): Promise<AttachmentItem> {
  const parsed = parseFirestoreAttachmentUrl(attachment.url);
  if (!parsed) {
    return attachment;
  }
  if (parsed.conversationId === targetConversationId) {
    return attachment;
  }

  let bytes: Uint8Array;
  let mimeType = attachment.mimeType;

  const cachedUrl = resolvedBlobUrlCache.get(attachment.url);
  if (cachedUrl) {
    const res = await fetch(cachedUrl);
    bytes = new Uint8Array(await res.arrayBuffer());
  } else {
    const fetched = await fetchFirestoreAttachmentBytes(attachment.url, attachment.mimeType);
    bytes = fetched.bytes;
    mimeType = fetched.mimeType;
  }

  return storeAttachmentBytesInConversation({
    conversationId: targetConversationId,
    uploaderId,
    fileName: sanitizeClientAttachmentName(attachment.fileName),
    mimeType,
    bytes,
    durationMs: attachment.durationMs,
    maxInlineBytes: 0,
  });
}

export async function triggerAttachmentDownload(attachment: AttachmentItem): Promise<void> {
  let href: string;
  if (isDataAttachmentUrl(attachment.url)) {
    href = dataUrlToBlobUrl(attachment.url, attachment.mimeType);
  } else if (parseFirestoreAttachmentUrl(attachment.url)) {
    href = await loadFirestoreAttachment(attachment.url, attachment.mimeType);
  } else {
    href = `${attachment.url}${attachment.url.includes('?') ? '&' : '?'}download=1`;
  }

  const anchor = document.createElement('a');
  anchor.href = href;
  anchor.download = attachment.fileName || 'attachment';
  anchor.rel = 'noopener noreferrer';
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
}
