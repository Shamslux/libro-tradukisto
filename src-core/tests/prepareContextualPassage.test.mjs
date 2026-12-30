import test from 'node:test';
import assert from 'node:assert/strict';

import {
  EpubProcessor,
} from '../dist/parser/epubProcessor.js';

import {
  prepareContextualPassage,
} from '../dist/translation/prepareContextualPassage.js';

const chapterId = 'contextual-preparation-fixture';

function fixture(content, passageIndex = 0) {
  const originalXhtml =
    '<html xmlns="http://www.w3.org/1999/xhtml">' +
    '<body>' + content + '</body></html>';

  const segments = new EpubProcessor()
    .splitIntoBlocks(originalXhtml, chapterId)
    .flatMap(block => block.segments);

  const passageIds = [
    ...new Set(segments.map(segment => segment.passageId)),
  ];

  assert.ok(passageIds[passageIndex]);

  return {
    originalXhtml,
    chapterId,
    passageId: passageIds[passageIndex],
    sourceLanguage: 'en',
    targetLanguage: 'pt',
  };
}

test('LT-REG-490: prepares a plain passage', () => {
  const request = fixture('<p>Alpha beta.</p>');
  const result = prepareContextualPassage(request);

  assert.equal(result.unit.text, 'Alpha beta.');
  assert.equal(result.passage.text, 'Alpha beta.');
  assert.equal(result.unit.passageId, request.passageId);
  assert.equal(result.passage.passageId, request.passageId);
  assert.equal(result.unit.characterCount, 11);
  assert.deepEqual(result.projections, []);
});

test('LT-REG-491: joins inline fragments into one linguistic unit', () => {
  const result = prepareContextualPassage(
    fixture('<p>The <em>young man</em> opened the door.</p>'),
  );

  assert.equal(
    result.unit.text,
    'The young man opened the door.',
  );

  assert.equal(result.unit.segmentIds.length, 3);
  assert.equal(result.projections.length, 1);

  const projection = result.projections[0];

  assert.equal(projection.status, 'resolved');
  assert.equal(projection.annotation.tagName, 'em');
  assert.deepEqual(projection.sourceRange, {
    start: 4,
    end: 13,
  });
});

test('LT-REG-492: preserves nested annotation relationships', () => {
  const result = prepareContextualPassage(
    fixture('<p><strong>Alpha <em>beta</em></strong>.</p>'),
  );

  assert.equal(result.unit.text, 'Alpha beta.');
  assert.equal(result.projections.length, 2);

  const outer = result.projections.find(
    item => item.annotation.tagName === 'strong',
  );

  const inner = result.projections.find(
    item => item.annotation.tagName === 'em',
  );

  assert.equal(outer.status, 'resolved');
  assert.equal(inner.status, 'resolved');

  assert.equal(
    inner.annotation.parentAnnotationId,
    outer.annotation.id,
  );

  assert.deepEqual(outer.sourceRange, {
    start: 0,
    end: 10,
  });

  assert.deepEqual(inner.sourceRange, {
    start: 6,
    end: 10,
  });
});

test('LT-REG-493: selects only the requested passage', () => {
  const result = prepareContextualPassage(
    fixture(
      '<p><em>First</em></p>' +
      '<p>Second <strong>passage</strong>.</p>' +
      '<p>Third</p>',
      1,
    ),
  );

  assert.equal(result.unit.text, 'Second passage.');
  assert.equal(result.projections.length, 1);
  assert.equal(
    result.projections[0].annotation.tagName,
    'strong',
  );
});

test('LT-REG-494: distinguishes identical passages by identity', () => {
  const content = '<p>Alpha</p><p>Alpha</p>';

  const first = prepareContextualPassage(fixture(content, 0));
  const second = prepareContextualPassage(fixture(content, 1));

  assert.equal(first.unit.text, second.unit.text);
  assert.notEqual(first.unit.id, second.unit.id);
  assert.notEqual(first.unit.passageId, second.unit.passageId);
});

test('LT-REG-495: preserves Unicode code-point coordinates', () => {
  const result = prepareContextualPassage(
    fixture('<p>\u{1F600} <em>Alpha</em></p>'),
  );

  assert.equal(result.unit.characterCount, 7);
  assert.equal(result.passage.characterCount, 7);

  assert.deepEqual(result.projections[0].sourceRange, {
    start: 2,
    end: 7,
  });
});

test('LT-REG-496: decodes XML entities as linguistic text', () => {
  const result = prepareContextualPassage(
    fixture('<p>A &amp; B &lt; C</p>'),
  );

  assert.equal(result.unit.text, 'A & B < C');
  assert.equal(result.passage.text, result.unit.text);
});

test('LT-REG-497: retains reference annotations for later decisions', () => {
  const result = prepareContextualPassage(
    fixture('<p>Read <a href="notes.xhtml">this</a>.</p>'),
  );

  assert.equal(result.unit.text, 'Read this.');
  assert.equal(result.projections.length, 1);

  const annotation = result.projections[0].annotation;

  assert.equal(annotation.tagName, 'a');
  assert.equal(annotation.classification.role, 'reference');
  assert.equal(annotation.attributes.href, 'notes.xhtml');
});

test('LT-REG-498: rejects a nonexistent passage', () => {
  const request = fixture('<p>Alpha</p>');

  assert.throws(
    () => prepareContextualPassage({
      ...request,
      passageId: 'nonexistent-passage',
    }),
    /Source passage not found/i,
  );
});

test('LT-REG-499: rejects malformed XHTML before preparation', () => {
  const request = fixture('<p>Alpha</p>');

  assert.throws(
    () => prepareContextualPassage({
      ...request,
      originalXhtml: request.originalXhtml.replace(
        '</p>',
        '</strong>',
      ),
    }),
    /Strict XML validation failed/i,
  );
});

test('LT-REG-500: flags oversized passages without fragmenting them', () => {
  const request = fixture('<p>Alpha beta.</p>');

  const oversized = prepareContextualPassage(request, 5);
  const exact = prepareContextualPassage(request, 11);

  assert.equal(oversized.unit.text, 'Alpha beta.');
  assert.equal(oversized.unit.exceedsLimit, true);
  assert.equal(exact.unit.exceedsLimit, false);
});

test('LT-REG-501: prepares immutable input deterministically', () => {
  const request = Object.freeze(
    fixture('<p>Alpha <em>beta</em>.</p>'),
  );

  const before = JSON.stringify(request);

  const first = prepareContextualPassage(request);
  const second = prepareContextualPassage(request);

  assert.deepEqual(first, second);
  assert.equal(JSON.stringify(request), before);

  assert.deepEqual(
    first.unit.segmentIds,
    first.passage.segments.map(item => item.segmentId),
  );
});
