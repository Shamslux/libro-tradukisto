import test from 'node:test';
import assert from 'node:assert/strict';

import {
  EpubProcessor,
  renderSegmentPreview,
} from '../dist/index.js';

const processor = new EpubProcessor();
const chapterId = 'annotation-fixture';

const XHTML = 'http://www.w3.org/1999/xhtml';
const EPUB = 'http://www.idpf.org/2007/ops';

const document = body =>
  `<html xmlns="${XHTML}" xmlns:epub="${EPUB}">` +
  `<body>${body}</body></html>`;

const extract = body =>
  processor.extractInlineAnnotations(
    document(body),
    chapterId,
  );

const segments = body =>
  processor.splitIntoBlocks(
    document(body),
    chapterId,
  ).flatMap(block => block.segments);

test('LT-REG-089: associates emphasis with structural segments', () => {
  const body = '<p>Read <i>this book</i> today.</p>';

  const nodes = segments(body);
  const annotations = extract(body);

  assert.equal(annotations.length, 1);

  const annotation = annotations[0];

  assert.equal(annotation.classification.role, 'emphasis');
  assert.equal(annotation.sourceText, 'this book');
  assert.deepEqual(annotation.segmentIds, [nodes[1].id]);
  assert.equal(annotation.passageId, nodes[1].passageId);
});

test('LT-REG-090: preserves nested annotation relationships', () => {
  const body =
    '<p>Read <i>this <b>important</b> book</i> today.</p>';

  const annotations = extract(body);

  const italic = annotations.find(a => a.tagName === 'i');
  const bold = annotations.find(a => a.tagName === 'b');

  assert.ok(italic);
  assert.ok(bold);

  assert.equal(bold.parentAnnotationId, italic.id);
  assert.equal(italic.sourceText, 'this important book');
  assert.equal(bold.sourceText, 'important');

  assert.ok(
    italic.segmentIds.includes(bold.segmentIds[0])
  );
});

test('LT-REG-091: records empty anchors and neighboring segments', () => {
  const body = '<p>Before<a id="page_iv"/>after.</p>';

  const nodes = segments(body);
  const annotation = extract(body)[0];

  assert.equal(annotation.classification.role, 'anchor');
  assert.equal(annotation.sourceText, '');
  assert.deepEqual(annotation.segmentIds, []);
  assert.equal(annotation.previousSegmentId, nodes[0].id);
  assert.equal(annotation.nextSegmentId, nodes[1].id);
  assert.equal(annotation.attributes.id, 'page_iv');
});

test('LT-REG-092: records images without textual segments', () => {
  const body =
    '<p>Before<img src="map.png" alt="Map"/>after.</p>';

  const nodes = segments(body);
  const annotation = extract(body)[0];

  assert.equal(annotation.classification.role, 'resource');
  assert.deepEqual(annotation.segmentIds, []);
  assert.equal(annotation.attributes.src, 'map.png');
  assert.equal(annotation.attributes.alt, 'Map');
  assert.equal(annotation.previousSegmentId, nodes[0].id);
  assert.equal(annotation.nextSegmentId, nodes[1].id);
});

test('LT-REG-093: preserves note reference associations', () => {
  const body =
    '<p>Text<a epub:type="noteref" href="#n1">' +
    '<sup>1</sup></a> continues.</p>';

  const annotations = extract(body);

  const note = annotations.find(a => a.tagName === 'a');
  const sup = annotations.find(a => a.tagName === 'sup');

  assert.ok(note);
  assert.ok(sup);

  assert.equal(note.classification.role, 'footnote-reference');
  assert.equal(note.sourceText, '1');
  assert.equal(note.attributes.href, '#n1');
  assert.deepEqual(note.segmentIds, sup.segmentIds);
  assert.equal(sup.parentAnnotationId, note.id);
});

test('LT-REG-094: retains unknown inline elements', () => {
  const annotations = extract(
    '<p>One <span class="calibre17">two</span> three.</p>'
  );

  assert.equal(annotations.length, 1);
  assert.equal(annotations[0].classification.role, 'unknown');
  assert.equal(annotations[0].sourceText, 'two');
  assert.equal(annotations[0].attributes.class, 'calibre17');
});

test('LT-REG-095: preserves original attributes and namespaces', () => {
  const annotations = extract(
    '<p><a xmlns:ops="' + EPUB + '" ' +
    'ops:type="noteref" href="#n1">1</a></p>'
  );

  const annotation = annotations[0];

  assert.equal(annotation.namespaceUri, XHTML);
  assert.equal(annotation.attributes['ops:type'], 'noteref');
  assert.equal(annotation.attributes['epub:type'], undefined);
  assert.equal(annotation.attributes['xmlns:ops'], EPUB);
});

test('LT-REG-096: does not associate neighboring passages', () => {
  const body =
    '<p>First.</p>' +
    '<p><a id="start"/>Second.<a id="end"/></p>' +
    '<p>Third.</p>';

  const nodes = segments(body);
  const annotations = extract(body);

  const start = annotations.find(
    a => a.attributes.id === 'start'
  );

  const end = annotations.find(
    a => a.attributes.id === 'end'
  );

  assert.ok(start);
  assert.ok(end);

  assert.equal(start.previousSegmentId, undefined);
  assert.equal(start.nextSegmentId, nodes[1].id);

  assert.equal(end.previousSegmentId, nodes[1].id);
  assert.equal(end.nextSegmentId, undefined);
});

test('LT-REG-097: produces deterministic unique annotation IDs', () => {
  const body =
    '<p><i>One</i> <i>Two</i> <b>Three</b></p>';

  const first = extract(body);
  const second = extract(body);

  assert.deepEqual(first, second);

  assert.equal(
    new Set(first.map(a => a.id)).size,
    first.length,
  );
});

test('LT-REG-098: preserves existing structural segment IDs', () => {
  const body =
    '<p>T<span class="smallcaps">HE</span> ' +
    '<i>book</i>.</p>';

  const before = segments(body);

  extract(body);

  const after = segments(body);

  assert.deepEqual(before, after);

  assert.deepEqual(
    after.map(segment => segment.id),
    [
      `${chapterId}::t0`,
      `${chapterId}::t1`,
      `${chapterId}::t2`,
      `${chapterId}::t3`,
    ],
  );

  assert.equal(renderSegmentPreview(after), 'THE book.');
});

test('LT-REG-099: records line breaks conservatively', () => {
  const body = '<p>First<br/>Second</p>';

  const nodes = segments(body);
  const annotation = extract(body)[0];

  assert.equal(annotation.tagName, 'br');
  assert.equal(annotation.classification.role, 'unknown');
  assert.deepEqual(annotation.segmentIds, []);
  assert.equal(annotation.previousSegmentId, nodes[0].id);
  assert.equal(annotation.nextSegmentId, nodes[1].id);
});

test('LT-REG-100: handles empty input and invalid chapter IDs', () => {
  assert.deepEqual(
    processor.extractInlineAnnotations('', chapterId),
    [],
  );

  assert.throws(
    () => processor.extractInlineAnnotations('<p>Text</p>', ''),
    /chapterId must not be empty/,
  );
});
