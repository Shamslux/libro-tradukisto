import test from 'node:test';
import assert from 'node:assert/strict';

import {
  EpubProcessor,
  renderSegmentPreview,
} from '../dist/index.js';

const processor = new EpubProcessor();

const XHTML = 'http://www.w3.org/1999/xhtml';
const SVG = 'http://www.w3.org/2000/svg';

const chapterId = 'edge-fixture';

const document = body =>
  `<html xmlns="${XHTML}">` +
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

test('LT-REG-101: preserves consecutive empty anchors', () => {
  const body =
    '<p>Before<a id="a1"/><a id="a2"/>after.</p>';

  const annotations = extract(body);
  const nodes = segments(body);

  assert.equal(annotations.length, 2);

  assert.deepEqual(
    annotations.map(a => a.attributes.id),
    ['a1', 'a2'],
  );

  for (const annotation of annotations) {
    assert.deepEqual(annotation.segmentIds, []);
    assert.equal(annotation.previousSegmentId, nodes[0].id);
    assert.equal(annotation.nextSegmentId, nodes[1].id);
  }

  assert.notEqual(annotations[0].id, annotations[1].id);
});

test('LT-REG-102: records anchors in empty paragraphs', () => {
  const annotations = extract(
    '<p><a id="page1"/></p>'
  );

  assert.equal(annotations.length, 1);

  const anchor = annotations[0];

  assert.equal(anchor.classification.role, 'anchor');
  assert.ok(anchor.passageId);
  assert.deepEqual(anchor.segmentIds, []);
  assert.equal(anchor.previousSegmentId, undefined);
  assert.equal(anchor.nextSegmentId, undefined);
});

test('LT-REG-103: retains standalone anchors without guessing a passage', () => {
  const annotations = extract(
    '<a id="chapter-start"/><p>Text.</p>'
  );

  assert.equal(annotations.length, 1);

  const anchor = annotations[0];

  assert.equal(anchor.classification.role, 'anchor');
  assert.equal(anchor.passageId, '');
  assert.equal(anchor.previousSegmentId, undefined);
  assert.equal(anchor.nextSegmentId, undefined);
});

test('LT-REG-104: avoids assigning multi-passage annotations to one passage', () => {
  const body =
    '<a href="chapter.xhtml">' +
    '<p>First.</p><p>Second.</p></a>';

  const nodes = segments(body);
  const annotations = extract(body);

  const link = annotations.find(a => a.tagName === 'a');

  assert.ok(link);
  assert.equal(link.passageId, '');

  assert.deepEqual(
    link.segmentIds,
    nodes.map(node => node.id),
  );

  assert.equal(link.previousSegmentId, undefined);
  assert.equal(link.nextSegmentId, undefined);
});

test('LT-REG-105: does not classify foreign emphasis as XHTML emphasis', () => {
  const annotations = extract(
    '<p>Before <f:i xmlns:f="urn:foreign">' +
    'Text</f:i> after.</p>'
  );

  const foreign = annotations.find(
    a => a.tagName === 'f:i'
  );

  assert.ok(foreign);
  assert.equal(foreign.namespaceUri, 'urn:foreign');
  assert.equal(foreign.classification.role, 'unknown');
});

test('LT-REG-106: recognizes prefixed XHTML emphasis', () => {
  const annotations = extract(
    `<p><h:em xmlns:h="${XHTML}">Text</h:em></p>`
  );

  assert.equal(annotations.length, 1);
  assert.equal(annotations[0].namespaceUri, XHTML);
  assert.equal(annotations[0].classification.role, 'emphasis');
  assert.equal(annotations[0].sourceText, 'Text');
});

test('LT-REG-107: does not infer emphasis from unresolved prefixes', () => {
  const annotations = extract(
    '<p><f:i>Text</f:i></p>'
  );

  assert.equal(annotations.length, 1);
  assert.equal(annotations[0].namespaceUri, undefined);
  assert.equal(annotations[0].classification.role, 'unknown');
});

test('LT-REG-108: keeps SVG text outside linguistic segments', () => {
  const body =
    `<p>Before<svg xmlns="${SVG}">` +
    '<a href="#shape"><text>Graphic text</text></a>' +
    '</svg>after.</p>';

  const nodes = segments(body);
  const annotations = extract(body);

  assert.equal(renderSegmentPreview(nodes), 'Beforeafter.');

  assert.ok(
    nodes.every(node =>
      !node.original.includes('Graphic text')
    )
  );

  const svg = annotations.find(a => a.tagName === 'svg');

  assert.ok(svg);
  assert.equal(svg.namespaceUri, SVG);
  assert.deepEqual(svg.segmentIds, []);

  assert.ok(
    annotations.every(a =>
      a.attributes.href !== '#shape'
    )
  );
});

test('LT-REG-109: keeps excluded code outside linguistic segments', () => {
  const body =
    '<p>Before<code><b>const x = 1;</b></code>after.</p>';

  const nodes = segments(body);
  const annotations = extract(body);

  assert.equal(renderSegmentPreview(nodes), 'Beforeafter.');

  const code = annotations.find(a => a.tagName === 'code');

  assert.ok(code);
  assert.deepEqual(code.segmentIds, []);
  assert.equal(code.sourceText, '');

  assert.ok(
    annotations.every(a => a.tagName !== 'b')
  );
});

test('LT-REG-110: preserves Unicode and internal whitespace', () => {
  const body =
    '<p>Before <i>caf\u00e9 <b>\u{1F600}</b> ' +
    '\u05e9\u05dc\u05d5\u05dd</i> after.</p>';

  const annotations = extract(body);

  const italic = annotations.find(a => a.tagName === 'i');

  assert.ok(italic);

  assert.equal(
    italic.sourceText,
    'caf\u00e9 \u{1F600} \u05e9\u05dc\u05d5\u05dd',
  );
});

test('LT-REG-111: records whitespace-only inline elements', () => {
  const body = '<p>Before<span> </span>after.</p>';

  const nodes = segments(body);
  const annotations = extract(body);

  assert.equal(renderSegmentPreview(nodes), 'Before after.');

  assert.equal(annotations.length, 1);

  const span = annotations[0];

  assert.deepEqual(span.segmentIds, []);
  assert.equal(span.previousSegmentId, nodes[0].id);
  assert.equal(span.nextSegmentId, nodes[1].id);
});

test('LT-REG-112: annotation identifiers are scoped to chapters', () => {
  const source = document('<p><i>Text</i></p>');

  const first = processor.extractInlineAnnotations(
    source,
    'chapter-one',
  );

  const second = processor.extractInlineAnnotations(
    source,
    'chapter-two',
  );

  assert.equal(first.length, 1);
  assert.equal(second.length, 1);

  assert.notEqual(first[0].id, second[0].id);

  assert.equal(
    first[0].elementPath,
    second[0].elementPath,
  );
});
