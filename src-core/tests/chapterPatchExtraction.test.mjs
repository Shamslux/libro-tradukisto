import test from 'node:test';
import assert from 'node:assert/strict';

import {
  EpubProcessor,
} from '../dist/parser/epubProcessor.js';

import {
  extractChapterPatch,
} from '../dist/reconstruction/chapterPatchExtraction.js';

import {
  composeChapterPatches,
} from '../dist/reconstruction/chapterComposition.js';

function chapter(body) {
  return (
    '<html xmlns="http://www.w3.org/1999/xhtml">' +
    '<body>' + body + '</body></html>'
  );
}

function passageIds(source) {
  const processor = new EpubProcessor();

  return [...new Set(
    processor
      .splitIntoBlocks(source, 'chapter')
      .flatMap(block => block.segments)
      .map(segment => segment.passageId),
  )];
}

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

  assert.fail('Expected patch extraction to be blocked.');
}

test('LT-REG-542: extracts exact original content coordinates', () => {
  const source = chapter('<p>Alpha</p>');
  const candidate = chapter('<p>Alfa</p>');
  const [id] = passageIds(source);
  const start = source.indexOf('Alpha');

  assert.deepEqual(
    extractChapterPatch(source, candidate, id),
    {
      passageId: id,
      start,
      end: start + 5,
      replacement: 'Alfa',
    },
  );
});

test('LT-REG-543: extracts length-changing inline XHTML', () => {
  const source = chapter(
    '<p>A <em>young man</em>.</p>',
  );

  const candidate = chapter(
    '<p>Um <em>jovem</em>.</p>',
  );

  const [id] = passageIds(source);

  const patch = extractChapterPatch(
    source,
    candidate,
    id,
  );

  assert.equal(
    patch.replacement,
    'Um <em>jovem</em>.',
  );

  assert.equal(
    composeChapterPatches(source, [patch]),
    candidate,
  );
});

test('LT-REG-544: identifies the correct repeated passage', () => {
  const source = chapter(
    '<p>Alpha</p><p>Alpha</p>',
  );

  const candidate = chapter(
    '<p>Alpha</p><p>Segundo</p>',
  );

  const [, id] = passageIds(source);

  const patch = extractChapterPatch(
    source,
    candidate,
    id,
  );

  assert.equal(
    patch.start,
    source.lastIndexOf('Alpha'),
  );

  assert.equal(
    composeChapterPatches(source, [patch]),
    candidate,
  );
});

test('LT-REG-545: respects quoted opening tag boundaries', () => {
  const source = chapter(
    '<p title="a > b">Alpha</p>',
  );

  const candidate = source.replace(
    'Alpha',
    'Alfa',
  );

  const [id] = passageIds(source);

  const patch = extractChapterPatch(
    source,
    candidate,
    id,
  );

  assert.equal(
    patch.start,
    source.indexOf('Alpha'),
  );

  assert.equal(patch.replacement, 'Alfa');
});

test('LT-REG-546: preserves lexical content outside the passage', () => {
  const source =
    '<?xml version="1.0"?>\r\n' +
    chapter(
      '<!-- before -->\r\n' +
      '<p class=\'a\'>Alpha</p>' +
      '<img src="cover.jpg"/>' +
      '<p>A &amp; B</p>\r\n',
    );

  const candidate = source.replace(
    'Alpha',
    'Alfa',
  );

  const [id] = passageIds(source);

  assert.equal(
    composeChapterPatches(source, [
      extractChapterPatch(source, candidate, id),
    ]),
    candidate,
  );
});

test('LT-REG-547: uses UTF-16 source coordinates', () => {
  const source = chapter(
    '<!-- \u{1F600} --><p>Alpha</p>',
  );

  const candidate = source.replace(
    'Alpha',
    '\u{1F600}Alfa',
  );

  const [id] = passageIds(source);

  const patch = extractChapterPatch(
    source,
    candidate,
    id,
  );

  assert.equal(
    patch.start,
    source.indexOf('Alpha'),
  );

  assert.equal(
    composeChapterPatches(source, [patch]),
    candidate,
  );
});

test('LT-REG-548: accepts an unchanged validated passage', () => {
  const source = chapter('<p>Alpha</p>');
  const [id] = passageIds(source);

  const patch = extractChapterPatch(
    source,
    source,
    id,
  );

  assert.equal(patch.replacement, 'Alpha');

  assert.equal(
    composeChapterPatches(source, [patch]),
    source,
  );
});

test('LT-REG-549: rejects changes before the selected passage', () => {
  const source = chapter(
    '<p>Before</p><p>Alpha</p>',
  );

  const candidate = chapter(
    '<p>Changed</p><p>Alfa</p>',
  );

  const [, id] = passageIds(source);

  assertBlocked(
    () => extractChapterPatch(source, candidate, id),
    /outside.*passage/i,
  );
});

test('LT-REG-550: rejects changes after the selected passage', () => {
  const source = chapter(
    '<p>Alpha</p><p>After</p>',
  );

  const candidate = chapter(
    '<p>Alfa</p><p>Changed</p>',
  );

  const [id] = passageIds(source);

  assertBlocked(
    () => extractChapterPatch(source, candidate, id),
    /outside.*passage/i,
  );
});

test('LT-REG-551: rejects changes to passage root attributes', () => {
  const source = chapter(
    '<p class="original">Alpha</p>',
  );

  const candidate = chapter(
    '<p class="changed">Alfa</p>',
  );

  const [id] = passageIds(source);

  assertBlocked(
    () => extractChapterPatch(source, candidate, id),
    /outside.*passage/i,
  );
});

test('LT-REG-552: rejects an invalid passage path', () => {
  const source = chapter('<p>Alpha</p>');

  assertBlocked(
    () => extractChapterPatch(
      source,
      source,
      '/root[999]',
    ),
    /passage|root/i,
  );
});

test('LT-REG-553: rejects malformed source or candidate XML', () => {
  const source = chapter('<p>Alpha</p>');
  const candidate = chapter('<p>Alfa</p>');
  const [id] = passageIds(source);

  const malformed = chapter('<p>Broken</q>');

  assertBlocked(
    () => extractChapterPatch(
      malformed,
      candidate,
      id,
    ),
    /XML/i,
  );

  assertBlocked(
    () => extractChapterPatch(
      source,
      malformed,
      id,
    ),
    /XML/i,
  );
});

test('LT-REG-554: composes independently extracted patches', () => {
  const source = chapter(
    '<p>Alpha</p><p>Beta</p><p>Gamma</p>',
  );

  const ids = passageIds(source);

  const patches = [
    extractChapterPatch(
      source,
      source.replace('Gamma', 'G'),
      ids[2],
    ),
    extractChapterPatch(
      source,
      source.replace('Alpha', 'Primeiro'),
      ids[0],
    ),
    extractChapterPatch(
      source,
      source.replace('Beta', 'B'),
      ids[1],
    ),
  ];

  assert.equal(
    composeChapterPatches(source, patches),
    chapter(
      '<p>Primeiro</p><p>B</p><p>G</p>',
    ),
  );
});

test('LT-REG-555: produces deterministic patch extraction', () => {
  const source = chapter('<p>Alpha</p>');
  const candidate = chapter('<p>Alfa</p>');
  const [id] = passageIds(source);

  assert.deepEqual(
    extractChapterPatch(source, candidate, id),
    extractChapterPatch(source, candidate, id),
  );
});
