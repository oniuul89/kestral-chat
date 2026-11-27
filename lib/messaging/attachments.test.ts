import test from 'node:test';
import assert from 'node:assert/strict';
import {
  base64ToBytes,
  buildDataAttachmentUrl,
  buildFirestoreAttachmentUrl,
  bytesToBase64,
  isClientAllowedAttachment,
  isDataAttachmentUrl,
  parseFirestoreAttachmentUrl,
  reassembleBase64Chunks,
  resolveClientMimeType,
  splitBytesIntoBase64Chunks,
} from './attachments';

test('buildFirestoreAttachmentUrl and parseFirestoreAttachmentUrl round-trip safely', () => {
  const url = buildFirestoreAttachmentUrl('dm_userA_userB', 'att-1234-5678');
  assert.equal(url, 'fs-att://dm_userA_userB/att-1234-5678');
  assert.deepEqual(parseFirestoreAttachmentUrl(url), {
    conversationId: 'dm_userA_userB',
    attachmentId: 'att-1234-5678',
  });
  assert.equal(parseFirestoreAttachmentUrl('/api/attachments/abc?k=123'), null);
  assert.equal(parseFirestoreAttachmentUrl('fs-att://../evil/id'), null);
});

test('splitBytesIntoBase64Chunks stores small files inline and large files in ordered chunks', () => {
  const small = new Uint8Array([1, 2, 3, 4, 250, 255]);
  const smallSplit = splitBytesIntoBase64Chunks(small, 10);
  assert.equal(smallSplit.chunks.length, 0);
  assert.ok(smallSplit.inlineData.length > 0);
  assert.deepEqual(reassembleBase64Chunks(smallSplit.inlineData, smallSplit.chunks), small);

  const large = new Uint8Array(25);
  for (let i = 0; i < large.length; i += 1) large[i] = i * 9;
  const largeSplit = splitBytesIntoBase64Chunks(large, 10);
  assert.equal(largeSplit.inlineData, '');
  assert.equal(largeSplit.chunks.length, 3);
  assert.deepEqual(reassembleBase64Chunks(largeSplit.inlineData, largeSplit.chunks), large);
});

test('bytesToBase64 and base64ToBytes preserve arbitrary binary payloads', () => {
  const payload = new Uint8Array(1024);
  for (let i = 0; i < payload.length; i += 1) payload[i] = i % 256;
  const encoded = bytesToBase64(payload);
  const decoded = base64ToBytes(encoded);
  assert.deepEqual(decoded, payload);
});

test('resolveClientMimeType and isClientAllowedAttachment allow safe chat files and block dangerous types', () => {
  assert.equal(resolveClientMimeType('', 'notes.txt'), 'text/plain');
  assert.equal(resolveClientMimeType('audio/mp4;codecs=mp4a.40.2', 'voice-note-1.m4a'), 'audio/mp4');
  assert.equal(isClientAllowedAttachment('image/jpeg', 'Face.jpeg'), true);
  assert.equal(isClientAllowedAttachment('audio/webm', 'voice-note-1.webm'), true);
  assert.equal(isClientAllowedAttachment('', 'notes.txt'), true);
  assert.equal(isClientAllowedAttachment('text/html', 'index.html'), false);
  assert.equal(isClientAllowedAttachment('image/svg+xml', 'icon.svg'), false);
  assert.equal(isClientAllowedAttachment('', 'installer.exe'), false);
});

test('buildDataAttachmentUrl and isDataAttachmentUrl encode and identify inline attachments', () => {
  const bytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  const url = buildDataAttachmentUrl('image/png', bytes);
  assert.equal(isDataAttachmentUrl(url), true);
  assert.equal(url.startsWith('data:image/png;base64,'), true);
  const decoded = base64ToBytes(url.slice('data:image/png;base64,'.length));
  assert.deepEqual(decoded, bytes);

  assert.equal(isDataAttachmentUrl('fs-att://dm_a_b/att-1'), false);
  assert.equal(isDataAttachmentUrl('https://example.com/photo.jpg'), false);
  assert.equal(isDataAttachmentUrl(null), false);
});

