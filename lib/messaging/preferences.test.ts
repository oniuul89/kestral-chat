import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ACCENT_PALETTES,
  DEFAULT_WORKSPACE_PREFS,
  filterSettingsSections,
  getAccentPalette,
  getChatFontSizePx,
  parseWorkspacePreferences,
  shouldSubmitComposerOnKeyDown,
} from './preferences';

test('parseWorkspacePreferences returns safe defaults on invalid or missing input', () => {
  assert.deepEqual(parseWorkspacePreferences(null), DEFAULT_WORKSPACE_PREFS);
  assert.deepEqual(parseWorkspacePreferences('{not json'), DEFAULT_WORKSPACE_PREFS);
  assert.deepEqual(
    parseWorkspacePreferences(
      JSON.stringify({
        accent: 'neon-invalid',
        chatScale: 'huge',
        density: 'ultra',
        bubbleStyle: 'pill',
        sendKey: 'tab',
        showTypingToOthers: 'yes',
      })
    ),
    DEFAULT_WORKSPACE_PREFS
  );
});

test('parseWorkspacePreferences preserves valid saved settings', () => {
  const parsed = parseWorkspacePreferences(
    JSON.stringify({
      accent: 'emerald',
      chatScale: 'large',
      density: 'compact',
      bubbleStyle: 'crisp',
      sendKey: 'mod-enter',
      showTypingToOthers: false,
    })
  );
  assert.deepEqual(parsed, {
    accent: 'emerald',
    chatScale: 'large',
    density: 'compact',
    bubbleStyle: 'crisp',
    sendKey: 'mod-enter',
    showTypingToOthers: false,
  });
});

test('all accent palettes define valid light and dark hex tokens and fallback cleanly', () => {
  const hexRe = /^#[0-9A-Fa-f]{6}$/;
  for (const palette of ACCENT_PALETTES) {
    assert.match(palette.swatch, hexRe);
    assert.match(palette.light.primary, hexRe);
    assert.match(palette.light.hover, hexRe);
    assert.match(palette.light.soft, hexRe);
    assert.match(palette.dark.primary, hexRe);
    assert.match(palette.dark.hover, hexRe);
    assert.match(palette.dark.soft, hexRe);
  }
  assert.equal(getAccentPalette('violet').label, 'Indigo');
  assert.equal(getChatFontSizePx('small'), '13px');
  assert.equal(getChatFontSizePx('default'), '14.5px');
  assert.equal(getChatFontSizePx('large'), '16px');
});

test('shouldSubmitComposerOnKeyDown honors both enter and mod-enter send modes', () => {
  assert.equal(
    shouldSubmitComposerOnKeyDown(
      { key: 'Enter', shiftKey: false, ctrlKey: false, metaKey: false },
      'enter'
    ),
    true
  );
  assert.equal(
    shouldSubmitComposerOnKeyDown(
      { key: 'Enter', shiftKey: true, ctrlKey: false, metaKey: false },
      'enter'
    ),
    false
  );
  assert.equal(
    shouldSubmitComposerOnKeyDown(
      { key: 'Enter', shiftKey: false, ctrlKey: false, metaKey: false },
      'mod-enter'
    ),
    false
  );
  assert.equal(
    shouldSubmitComposerOnKeyDown(
      { key: 'Enter', shiftKey: false, ctrlKey: true, metaKey: false },
      'mod-enter'
    ),
    true
  );
  assert.equal(
    shouldSubmitComposerOnKeyDown(
      { key: 'Enter', shiftKey: false, ctrlKey: false, metaKey: true },
      'mod-enter'
    ),
    true
  );
});

test('filterSettingsSections matches labels, summaries, and keywords', () => {
  assert.equal(filterSettingsSections('').length, 5);
  assert.deepEqual(
    filterSettingsSections('dark').map((s) => s.id),
    ['appearance']
  );
  assert.deepEqual(
    filterSettingsSections('sign out').map((s) => s.id),
    ['account']
  );
  assert.deepEqual(
    filterSettingsSections('chime').map((s) => s.id),
    ['notifications']
  );
  assert.deepEqual(
    filterSettingsSections('typing').map((s) => s.id),
    ['privacy']
  );
  assert.deepEqual(filterSettingsSections('zzzz-not-found'), []);
});
