import test from 'node:test';
import assert from 'node:assert/strict';

import {
  EpubProcessor,
} from '../dist/index.js';

import {
  buildPassageCoordinates,
  sliceTextRange,
} from '../dist/alignment/textCoordinates.js';

import {
  projectAnnotations,
} from '../dist/alignment/annotationProjection.js';

const processor = new EpubProcessor();

const fixture = body => {
  const source =
    '<html xmlns="http://www.w3.org/1999/xhtml">' +
    '<body>' + body + '</body></html>';

  const chapterId = 'projection-fixture';

  const segments = processor.splitIntoBlocks(
    source,
    chapterId,
  ).flatMap(block => block.segments);

  const annotations = processor.extractInlineAnnotations(
    source,
    chapterId,
  );

  return {
    segments,
    annotations,
    passage: buildPassageCoordinates(segments),
  };
};

const project = body => {
  const { passage, annotations } = fixture(body);

  return projectAnnotations(passage, annotations);
};

test('LT-REG-128: projects a single emphasis segment', () => {
  const [result] = project(
    '<p>He read <i>the book</i> yesterday.</p>'
  );

  assert.equal(result.status, 'resolved');

  assert.deepEqual(
    result.sourceRange,
    { start: 8, end: 16 },
  );
});

test('LT-REG-129: projects nested annotations independently', () => {
  const results = project(
    '<p>Read <i>this <b>important</b> book</i> today.</p>'
  );

  const italic = results.find(
    r => r.annotation.tagName === 'i'
  );

  const bold = results.find(
    r => r.annotation.tagName === 'b'
  );

  assert.equal(italic.status, 'resolved');
  assert.equal(bold.status, 'resolved');

  assert.deepEqual(
    italic.sourceRange,
    { start: 5, end: 24 },
  );

  assert.deepEqual(
    bold.sourceRange,
    { start: 10, end: 19 },
  );

  assert.equal(
    bold.annotation.parentAnnotationId,
    italic.annotation.id,
  );
});

test('LT-REG-130: projects unambiguous empty anchors', () => {
  const [result] = project(
    '<p>Before<a id="page1"/>after.</p>'
  );

  assert.equal(result.status, 'resolved');

  assert.deepEqual(
    result.sourceRange,
    { start: 6, end: 6 },
  );
});

test('LT-REG-131: projects anchors at passage boundaries', () => {
  const results = project(
    '<p><a id="start"/>Text.<a id="end"/></p>'
  );

  assert.deepEqual(
    results.map(r => r.status),
    ['resolved', 'resolved'],
  );

  assert.deepEqual(
    results.map(r => r.sourceRange),
    [
      { start: 0, end: 0 },
      { start: 5, end: 5 },
    ],
  );
});

test('LT-REG-132: preserves consecutive anchor ordering', () => {
  const results = project(
    '<p>A<a id="one"/><a id="two"/>B</p>'
  );

  assert.deepEqual(
    results.map(r => r.annotation.attributes.id),
    ['one', 'two'],
  );

  assert.deepEqual(
    results.map(r => r.status),
    ['resolved', 'resolved'],
  );

  assert.deepEqual(
    results.map(r => r.sourceRange),
    [
      { start: 1, end: 1 },
      { start: 1, end: 1 },
    ],
  );
});

test('LT-REG-133: refuses ambiguous whitespace boundaries', () => {
  const [result] = project(
    '<p>Before<a id="page1"/> after</p>'
      .replace(' after', '<!--gap--> <b>after</b>')
  );

  assert.equal(result.status, 'unresolved');
  assert.equal(result.reason, 'ambiguous-boundary');
});

test('LT-REG-134: refuses whitespace-only inline projection', () => {
  const [result] = project(
    '<p>Before<span> </span>after.</p>'
  );

  assert.equal(result.status, 'unresolved');
  assert.equal(result.reason, 'ambiguous-boundary');
});

test('LT-REG-135: projects Unicode code-point coordinates', () => {
  const [result] = project(
    '<p>A\u{1F600}<i>caf\u00e9</i>B</p>'
  );

  assert.equal(result.status, 'resolved');

  assert.deepEqual(
    result.sourceRange,
    { start: 2, end: 6 },
  );
});

test('LT-REG-136: rejects missing segment associations', () => {
  const { passage, annotations } = fixture(
    '<p>Read <i>this</i> today.</p>'
  );

  const [result] = projectAnnotations(
    passage,
    [{
      ...annotations[0],
      segmentIds: ['missing-id'],
    }],
  );

  assert.equal(result.status, 'unresolved');
  assert.equal(result.reason, 'missing-segment');
});

test('LT-REG-137: rejects noncontiguous segment associations', () => {
  const { passage, annotations, segments } = fixture(
    '<p>One <i>two</i> three.</p>'
  );

  const [result] = projectAnnotations(
    passage,
    [{
      ...annotations[0],
      segmentIds: [segments[0].id, segments[2].id],
    }],
  );

  assert.equal(result.status, 'unresolved');
  assert.equal(result.reason, 'noncontiguous-segments');
});

test('LT-REG-138: rejects reversed segment associations', () => {
  const { passage, annotations, segments } = fixture(
    '<p>One <i>two</i> three.</p>'
  );

  const [result] = projectAnnotations(
    passage,
    [{
      ...annotations[0],
      segmentIds: [segments[2].id, segments[1].id],
    }],
  );

  assert.equal(result.status, 'unresolved');
  assert.equal(result.reason, 'noncontiguous-segments');
});

test('LT-REG-139: rejects mismatched annotation source text', () => {
  const { passage, annotations } = fixture(
    '<p>Read <i>this</i> today.</p>'
  );

  const [result] = projectAnnotations(
    passage,
    [{
      ...annotations[0],
      sourceText: 'different text',
    }],
  );

  assert.equal(result.status, 'unresolved');
  assert.equal(result.reason, 'source-text-mismatch');
});

test('LT-REG-140: retains annotations without assigned passages', () => {
  const [result] = project(
    '<a id="chapter-start"/><p>Text.</p>'
  );

  assert.equal(result.status, 'unresolved');
  assert.equal(result.reason, 'unassigned-passage');
});

test('LT-REG-141: rejects annotations from another passage', () => {
  const { passage, annotations } = fixture(
    '<p>Read <i>this</i> today.</p>'
  );

  const [result] = projectAnnotations(
    passage,
    [{
      ...annotations[0],
      passageId: 'different-passage',
    }],
  );

  assert.equal(result.status, 'unresolved');
  assert.equal(result.reason, 'passage-mismatch');
});

test('LT-REG-142: rejects duplicate annotation identifiers', () => {
  const { passage, annotations } = fixture(
    '<p>Read <i>this</i> today.</p>'
  );

  assert.throws(
    () => projectAnnotations(
      passage,
      [annotations[0], annotations[0]],
    ),
    /Duplicate annotation ID/,
  );
});

test('LT-REG-143: resolved text ranges recover source text', () => {
  const { passage, annotations } = fixture(
    '<p>Read <i>this <b>important</b> book</i> ' +
    '<a href="book.xhtml">today</a>.</p>'
  );

  const before = JSON.stringify({ passage, annotations });

  const results = projectAnnotations(
    passage,
    annotations,
  );

  assert.equal(results.length, annotations.length);

  for (const result of results) {
    assert.equal(result.status, 'resolved');

    assert.equal(
      sliceTextRange(passage.text, result.sourceRange),
      result.annotation.sourceText,
    );
  }

  assert.equal(
    JSON.stringify({ passage, annotations }),
    before,
  );
});
