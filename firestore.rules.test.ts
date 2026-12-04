import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const rulesPath = path.resolve(process.cwd(), 'firestore.rules');
const draftPath = path.resolve(process.cwd(), 'DRAFT_firestore.rules');
const activeRulesPath = fs.existsSync(rulesPath) ? rulesPath : draftPath;
const rulesSource = fs.readFileSync(activeRulesPath, 'utf8');

test('firestore.rules includes rules_version 2 and default-deny catch-all', () => {
  assert.match(rulesSource, /rules_version\s*=\s*'2';/);
  assert.match(rulesSource, /match\s+\/\{document=\*\*\}\s*\{\s*allow\s+read,\s*write:\s*if\s+false;\s*\}/);
});

test('firestore.rules enforces verified user, ID regex, and PII isolation', () => {
  assert.match(rulesSource, /request\.auth\.token\.email_verified\s*==\s*true/);
  assert.match(rulesSource, /id\.matches\('\^\[a-zA-Z0-9_\\\\-\]\+\$'\)/);
  assert.match(rulesSource, /match\s+\/private\/\{docId\}/);
  assert.match(rulesSource, /isOwner\(userId\)/);
});

test('firestore.rules protects conversations with Master Gate, existsAfter atomicity, and action-based updates', () => {
  assert.match(rulesSource, /function\s+isConversationMember\(conversationId\)/);
  assert.match(rulesSource, /existsAfter\(/);
  assert.match(rulesSource, /affectedKeys\(\)\.hasOnly\(/);
  assert.match(rulesSource, /request\.time/);
});

test('firestore.rules restricts message body length to 4000 and attachments size to <= 5 matching blueprint', () => {
  const blueprint = JSON.parse(
    fs.readFileSync(path.resolve(process.cwd(), 'firebase-blueprint.json'), 'utf8')
  ) as {
    entities: {
      Message: { properties: { body: { maxLength: number } } };
      UserPublicProfile: { properties: { username: { pattern: string; maxLength: number } } };
    };
  };
  assert.equal(blueprint.entities.Message.properties.body.maxLength, 4000);
  assert.ok(rulesSource.includes('4000'));
  assert.ok(rulesSource.includes('attachments.size() <= 5'));
  assert.ok(rulesSource.includes(blueprint.entities.UserPublicProfile.properties.username.pattern));
});

test('firestore.rules restricts Admin RBAC exclusively to verified mozammelhaquexo@gmail.com and blocks creating new admins', () => {
  assert.match(rulesSource, /function\s+isBootstrappedAdmin\(\)[\s\S]*?mozammelhaquexo@gmail\.com/);
  assert.equal(rulesSource.includes('oniuulhasanoni@gmail.com'), false);
  assert.match(rulesSource, /!\('isSuspended'\s+in\s+incoming\(\)\)/);
  assert.match(rulesSource, /match\s+\/adminConfig\/\{docId\}/);
  assert.match(rulesSource, /match\s+\/admins\/\{adminId\}[\s\S]*?allow\s+create:\s*if\s+false;/);
  assert.match(rulesSource, /match\s+\/reports\/\{reportId\}/);
});

test('firestore.rules protects conversation attachments and restricts calls to audio-only', () => {
  assert.match(rulesSource, /match\s+\/attachments\/\{attachmentId\}/);
  assert.match(rulesSource, /match\s+\/chunks\/\{chunkIndex\}/);
  assert.match(rulesSource, /isValidConversationAttachment/);
  assert.match(rulesSource, /data\.callKind\s*==\s*'audio'/);
});

test('firestore.rules validates admin retention policy with keepRecentDays < cycleDays and admin-only writes', () => {
  assert.match(rulesSource, /function\s+isValidAdminRetentionConfig\(data\)/);
  assert.match(rulesSource, /data\.keepRecentDays\s*<\s*data\.cycleDays/);
  assert.match(rulesSource, /docId\s*==\s*'retention'\s*&&\s*isValidAdminRetentionConfig\(incoming\(\)\)/);
});

test('firestore.rules secures per-group unique nicknames isolated to group conversations and self-ownership', () => {
  assert.match(rulesSource, /function\s+isValidGroupNicknameClaim\(data,\s*conversationId,\s*nicknameKey\)/);
  assert.match(rulesSource, /match\s+\/nicknames\/\{nicknameKey\}/);
  assert.match(rulesSource, /'groupNickname',\s*'groupNicknameKey'/);
  assert.match(rulesSource, /existing\(\)\.userId\s*==\s*request\.auth\.uid/);
});

test('firestore.rules secures per-user incomingCalls inbox with owner-only list and conversation membership gate on create', () => {
  assert.match(rulesSource, /match\s+\/incomingCalls\/\{signalId\}/);
  assert.match(
    rulesSource,
    /match\s+\/incomingCalls\/\{signalId\}[\s\S]*?allow\s+list:\s*if\s+isOwner\(userId\)\s*\|\|\s*isAdmin\(\);/
  );
  assert.match(
    rulesSource,
    /match\s+\/incomingCalls\/\{signalId\}[\s\S]*?incoming\(\)\.targetUserId\s*==\s*userId/
  );
  assert.match(
    rulesSource,
    /match\s+\/incomingCalls\/\{signalId\}[\s\S]*?isConversationMember\(incoming\(\)\.conversationId\)/
  );
});

test('firestore.rules secures deletedUsers tombstones and blocks deleted UIDs from recreating profiles', () => {
  assert.match(rulesSource, /function\s+isNotDeletedUser\(\)/);
  assert.match(rulesSource, /function\s+isValidDeletedUserRecord\(data,\s*userId\)/);
  assert.match(rulesSource, /match\s+\/deletedUsers\/\{userId\}/);
  assert.match(
    rulesSource,
    /match\s+\/deletedUsers\/\{userId\}[\s\S]*?allow\s+get:\s*if\s+isSignedIn\(\)\s*&&\s*isValidId\(userId\)\s*&&\s*\(isOwner\(userId\)\s*\|\|\s*isAdmin\(\)\);/
  );
  assert.match(
    rulesSource,
    /match\s+\/deletedUsers\/\{userId\}[\s\S]*?userId\s*!=\s*request\.auth\.uid/
  );
  assert.match(
    rulesSource,
    /match\s+\/users\/\{userId\}[\s\S]*?allow\s+create:[\s\S]*?isNotDeletedUser\(\);/
  );
  assert.match(
    rulesSource,
    /\(isConversationMember\(conversationId\)\s*\|\|\s*isAdmin\(\)\)/
  );
  assert.match(
    rulesSource,
    /affectedKeys\(\)\.hasOnly\(\['replyToId',\s*'replyToPreview'\]\)/
  );
});

