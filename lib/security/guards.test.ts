import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isAllowedAttachment,
  isSafeInlineMimeType,
  resolveAttachmentMimeType,
  resolveSafeStoragePath,
  sanitizeFileName,
} from './guards';
import { extractFirebaseTokenFromHeaders } from '../firebase/verify-token';

test('resolveAttachmentMimeType infers MIME from extension when browser sends empty or octet-stream', () => {
  assert.equal(resolveAttachmentMimeType('', 'notes.txt'), 'text/plain');
  assert.equal(resolveAttachmentMimeType('application/octet-stream', 'archive.zip'), 'application/zip');
  assert.equal(resolveAttachmentMimeType('audio/webm;codecs=opus', 'voice-note-1.webm'), 'audio/webm');
  assert.equal(resolveAttachmentMimeType('video/webm', 'voice-note-123.webm'), 'audio/webm');
  assert.equal(resolveAttachmentMimeType('application/x-zip-compressed', 'bundle.zip'), 'application/zip');
  assert.equal(resolveAttachmentMimeType('audio/x-m4a', 'clip.m4a'), 'audio/mp4');
});

test('isAllowedAttachment allows images, audio, txt, pdf, office docs, archives, and blocks active/executable files', () => {
  assert.equal(isAllowedAttachment('image/png', 'photo.png'), true);
  assert.equal(isAllowedAttachment('audio/webm;codecs=opus', 'voice-note-1.webm'), true);
  assert.equal(isAllowedAttachment('', 'readme.txt'), true);
  assert.equal(isAllowedAttachment('application/pdf', 'spec.pdf'), true);
  assert.equal(isAllowedAttachment('application/x-zip-compressed', 'files.zip'), true);
  assert.equal(isAllowedAttachment('', 'notes.md'), true);
  assert.equal(isAllowedAttachment('application/octet-stream', 'backup.bin'), true);

  // Blocked active web and executable types
  assert.equal(isAllowedAttachment('text/html', 'evil.html'), false);
  assert.equal(isAllowedAttachment('image/svg+xml', 'xss.svg'), false);
  assert.equal(isAllowedAttachment('application/javascript', 'script.js'), false);
  assert.equal(isAllowedAttachment('', 'payload.exe'), false);
  assert.equal(isAllowedAttachment('text/plain', 'index.html'), false);
  assert.equal(isAllowedAttachment('', 'run.sh'), false);
});

test('isSafeInlineMimeType allows raster images and audio inline, forces download for text/html/pdf/archives', () => {
  assert.equal(isSafeInlineMimeType('image/png'), true);
  assert.equal(isSafeInlineMimeType('audio/webm'), true);
  assert.equal(isSafeInlineMimeType('audio/mp4'), true);
  assert.equal(isSafeInlineMimeType('image/svg+xml'), false);
  assert.equal(isSafeInlineMimeType('text/plain'), false);
  assert.equal(isSafeInlineMimeType('application/pdf'), false);
});

test('resolveSafeStoragePath confines files to baseDir and prevents path traversal', () => {
  const safe = resolveSafeStoragePath('/tmp/uploads', 'abc_report.txt');
  assert.equal(safe, '/tmp/uploads/abc_report.txt');
  const traversal = resolveSafeStoragePath('/tmp/uploads', '../../etc/passwd');
  assert.ok(traversal.startsWith('/tmp/uploads/'));
  assert.equal(sanitizeFileName('..hidden.txt'), 'hidden.txt');
});

test('extractFirebaseTokenFromHeaders prefers X-Firebase-Auth over Authorization header', () => {
  const both = new Headers({
    'X-Firebase-Auth': 'firebase-jwt-token',
    Authorization: 'Bearer cloud-run-iap-token',
  });
  assert.equal(extractFirebaseTokenFromHeaders(both), 'firebase-jwt-token');

  const fallback = new Headers({
    Authorization: 'Bearer direct-token',
  });
  assert.equal(extractFirebaseTokenFromHeaders(fallback), 'direct-token');

  const empty = new Headers();
  assert.equal(extractFirebaseTokenFromHeaders(empty), null);
});
