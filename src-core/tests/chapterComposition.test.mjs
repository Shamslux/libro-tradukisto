import test from 'node:test';
import assert from 'node:assert/strict';

import {
  composeChapterPatches,
} from '../dist/reconstruction/chapterComposition.js';

function patch(passageId, start, end, replacement) {
  return {
    passageId,
    start,
    end,
    replacement,
  };
}

/**
 * During RED, unexpected implementation errors must
 * remain distinguishable from expected validation
 * errors.
 */
function assertBlocked(operation, pattern) {
  try {
    operation();
  } catch (error) {
    if (
      error instanceof Error &&
      error.message === 'Not implemented.'
    ) {
      throw error;
    }

    assert.match(
      error instanceof Error
        ? error.message
        : String(error),
      pattern,
    );

    return;
  }

  assert.fail('Expected composition to be blocked.');
}

test('LT-REG-526: preserves the original without patches', () => {
  const source = '<p>Alpha</p>';

  assert.equal(
    composeChapterPatches(source, []),
    source,
  );
});

test('LT-REG-527: replaces one exact source interval', () => {
  assert.equal(
    composeChapterPatches(
      '<p>Alpha</p>',
      [patch('a', 3, 8, 'Alfa')],
    ),
    '<p>Alfa</p>',
  );
});

test('LT-REG-528: composes multiple length-changing replacements', () => {
  assert.equal(
    composeChapterPatches(
      'Alpha|Beta|Gamma',
      [
        patch('a', 0, 5, 'A'),
        patch('b', 6, 10, 'Segundo'),
        patch('c', 11, 16, 'G'),
      ],
    ),
    'A|Segundo|G',
  );
});

test('LT-REG-529: accepts patches in arbitrary order', () => {
  assert.equal(
    composeChapterPatches(
      'Alpha|Beta|Gamma',
      [
        patch('c', 11, 16, 'G'),
        patch('a', 0, 5, 'A'),
        patch('b', 6, 10, 'B'),
      ],
    ),
    'A|B|G',
  );
});

test('LT-REG-530: distinguishes identical source passages', () => {
  assert.equal(
    composeChapterPatches(
      '<p>Alpha</p><p>Alpha</p>',
      [
        patch('first', 3, 8, 'Primeiro'),
        patch('second', 15, 20, 'Segundo'),
      ],
    ),
    '<p>Primeiro</p><p>Segundo</p>',
  );
});

test('LT-REG-531: preserves untouched lexical XHTML', () => {
  const source =
    '<?xml version="1.0"?>\r\n' +
    '<html xmlns="http://www.w3.org/1999/xhtml">' +
    '<body><p class=\'a\'>Alpha</p>\r\n' +
    '<!-- preserved -->' +
    '<img src="a.jpg"/>' +
    '<p>A &amp; B</p></body></html>';

  const start = source.indexOf('Alpha');

  assert.equal(
    composeChapterPatches(
      source,
      [patch('a', start, start + 5, 'Alfa')],
    ),
    source.replace('Alpha', 'Alfa'),
  );
});

test('LT-REG-532: uses UTF-16 rather than code-point offsets', () => {
  const source = 'A\u{1F600}Alpha';

  assert.equal(
    composeChapterPatches(
      source,
      [patch('a', 3, 8, 'Alfa')],
    ),
    'A\u{1F600}Alfa',
  );
});

test('LT-REG-533: accepts adjacent non-overlapping intervals', () => {
  assert.equal(
    composeChapterPatches(
      'AlphaBeta',
      [
        patch('a', 0, 5, 'A'),
        patch('b', 5, 9, 'B'),
      ],
    ),
    'AB',
  );
});

test('LT-REG-534: rejects duplicate passage identities', () => {
  assertBlocked(
    () => composeChapterPatches(
      'AlphaBeta',
      [
        patch('same', 0, 5, 'A'),
        patch('same', 5, 9, 'B'),
      ],
    ),
    /Duplicate passage ID/i,
  );
});

test('LT-REG-535: rejects partially overlapping intervals', () => {
  assertBlocked(
    () => composeChapterPatches(
      'AlphaBeta',
      [
        patch('a', 0, 6, 'A'),
        patch('b', 5, 9, 'B'),
      ],
    ),
    /Overlapping chapter patches/i,
  );
});

test('LT-REG-536: rejects nested and identical intervals', () => {
  for (const ranges of [
    [[0, 9], [2, 5]],
    [[0, 5], [0, 5]],
  ]) {
    assertBlocked(
      () => composeChapterPatches(
        'AlphaBeta',
        [
          patch('a', ...ranges[0], 'A'),
          patch('b', ...ranges[1], 'B'),
        ],
      ),
      /Overlapping chapter patches/i,
    );
  }
});

test('LT-REG-537: rejects invalid numeric source ranges', () => {
  for (const [start, end] of [
    [-1, 5],
    [0, 10],
    [5, 2],
    [2, 2],
    [0.5, 5],
    [0, Infinity],
    [NaN, 5],
    [0, Number.MAX_SAFE_INTEGER + 1],
  ]) {
    assertBlocked(
      () => composeChapterPatches(
        'AlphaBeta',
        [patch('a', start, end, 'A')],
      ),
      /Invalid chapter patch range/i,
    );
  }
});

test('LT-REG-538: rejects ranges splitting surrogate pairs', () => {
  const source = 'A\u{1F600}B';

  for (const [start, end] of [
    [0, 2],
    [2, 4],
  ]) {
    assertBlocked(
      () => composeChapterPatches(
        source,
        [patch('a', start, end, 'X')],
      ),
      /Surrogate pair/i,
    );
  }
});

test('LT-REG-539: rejects malformed Unicode source and replacement', () => {
  assertBlocked(
    () => composeChapterPatches(
      'Alpha\uD800',
      [],
    ),
    /Malformed Unicode/i,
  );

  assertBlocked(
    () => composeChapterPatches(
      'Alpha',
      [patch('a', 0, 5, 'Alfa\uD800')],
    ),
    /Malformed Unicode/i,
  );
});

test('LT-REG-540: rejects invalid passage identities and replacements', () => {
  for (const invalid of [
    patch('', 0, 5, 'A'),
    patch(' ', 0, 5, 'A'),
    patch(null, 0, 5, 'A'),
  ]) {
    assertBlocked(
      () => composeChapterPatches('Alpha', [invalid]),
      /Invalid passage ID/i,
    );
  }

  for (const replacement of [null, 42, undefined]) {
    assertBlocked(
      () => composeChapterPatches(
        'Alpha',
        [patch('a', 0, 5, replacement)],
      ),
      /Invalid chapter patch replacement/i,
    );
  }
});

test('LT-REG-541: preserves immutable patches and deterministic output', () => {
  const patches = Object.freeze([
    Object.freeze(patch('b', 5, 9, 'B')),
    Object.freeze(patch('a', 0, 5, 'A')),
  ]);

  const before = JSON.stringify(patches);

  const first = composeChapterPatches(
    'AlphaBeta',
    patches,
  );

  const second = composeChapterPatches(
    'AlphaBeta',
    patches,
  );

  assert.equal(first, 'AB');
  assert.equal(first, second);
  assert.equal(JSON.stringify(patches), before);
});
