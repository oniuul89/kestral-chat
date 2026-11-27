import test from 'node:test';
import assert from 'node:assert/strict';
import { sendMessageSchema, signUpSchema } from './schemas';

test('signUpSchema enforces lowercase username and password length', () => {
  const valid = signUpSchema.safeParse({
    email: 'alex@example.com',
    password: 'password123',
    displayName: 'Alex Mercer',
    username: 'Alex_01',
  });
  assert.equal(valid.success, true);
  if (valid.success) {
    assert.equal(valid.data.username, 'alex_01');
  }

  const invalid = signUpSchema.safeParse({
    email: 'bad-email',
    password: '123',
    displayName: 'A',
    username: 'a!',
  });
  assert.equal(invalid.success, false);
});

test('sendMessageSchema rejects empty body without attachments', () => {
  const empty = sendMessageSchema.safeParse({
    clientMessageId: 'client-msg-123',
    messageType: 'text',
    body: '   ',
    attachmentIds: [],
  });
  assert.equal(empty.success, false);

  const valid = sendMessageSchema.safeParse({
    clientMessageId: 'client-msg-123',
    messageType: 'text',
    body: 'Hello world',
    attachmentIds: [],
  });
  assert.equal(valid.success, true);
});
