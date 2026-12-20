import test from 'node:test';
import assert from 'node:assert/strict';

import {
  classifyInlineElement,
} from '../dist/parser/inlineClassification.js';

function classify(tagName, attributes = {}, extra = {}) {
  return classifyInlineElement({
    tagName,
    attributes,
    hasText: true,
    hasChildren: true,
    ...extra,
  });
}

test('LT-REG-049: recognizes italic emphasis', () => {
  assert.equal(classify('i').role, 'emphasis');
});

test('LT-REG-050: recognizes bold emphasis', () => {
  assert.equal(classify('b').role, 'emphasis');
});

test('LT-REG-051: recognizes semantic emphasis', () => {
  assert.equal(classify('em').role, 'emphasis');
  assert.equal(classify('strong').role, 'emphasis');
});

test('LT-REG-052: identifies smallcaps heuristically', () => {
  const result = classify('span', {
    class: 'calibre smallcaps',
  });

  assert.equal(result.role, 'typographic');
  assert.equal(result.evidence, 'heuristic');
});

test('LT-REG-053: does not assume unknown CSS semantics', () => {
  assert.equal(
    classify('span', { class: 'calibre17' }).role,
    'unknown',
  );
});

test('LT-REG-054: leaves unclassified spans unknown', () => {
  assert.equal(classify('span').role, 'unknown');
});

test('LT-REG-055: recognizes ordinary hyperlinks', () => {
  const result = classify('a', {
    href: 'https://example.org',
  });

  assert.equal(result.role, 'reference');
  assert.equal(result.evidence, 'explicit');
});

test('LT-REG-056: recognizes explicit note references', () => {
  const result = classify('a', {
    href: '#note1',
    role: 'doc-noteref',
  });

  assert.equal(result.role, 'footnote-reference');
  assert.equal(result.evidence, 'explicit');
});

test('LT-REG-057: treats unresolved EPUB note types conservatively', () => {
  const result = classify('a', {
    href: '#note1',
    'epub:type': 'noteref',
  });

  assert.equal(result.role, 'footnote-candidate');
  assert.equal(result.evidence, 'heuristic');
});

test('LT-REG-058: recognizes superscript note candidates', () => {
  const result = classify(
    'a',
    { href: '#note2' },
    { containsSuperscript: true },
  );

  assert.equal(result.role, 'footnote-candidate');
  assert.equal(result.evidence, 'heuristic');
});

test('LT-REG-059: does not classify ordinary superscripts as notes', () => {
  assert.equal(classify('sup').role, 'unknown');
});

test('LT-REG-060: recognizes empty pagination anchors', () => {
  const result = classify(
    'a',
    { id: 'page_iv' },
    { hasText: false, hasChildren: false },
  );

  assert.equal(result.role, 'anchor');
});

test('LT-REG-061: does not classify nonempty anchors as empty', () => {
  assert.equal(
    classify('a', { id: 'chapter1' }).role,
    'unknown',
  );
});

test('LT-REG-062: recognizes embedded resources', () => {
  assert.equal(
    classify('img', { src: 'figure.png' }).role,
    'resource',
  );

  assert.equal(classify('video').role, 'resource');
});

test('LT-REG-063: distinguishes foreign namespaces', () => {
  const result = classify('a', { href: '#x' }, {
    namespaceUri: 'http://www.w3.org/2000/svg',
  });

  assert.equal(result.role, 'unknown');

  assert.equal(
    classify('xhtml:em', {}, {
      namespaceUri: 'http://www.w3.org/1999/xhtml',
    }).role,
    'emphasis',
  );

  assert.equal(
    classify('foreign:em').role,
    'unknown',
  );
});

test('LT-REG-064: classification does not mutate input', () => {
  const attributes = Object.freeze({
    class: 'smallcaps',
    id: 'example',
  });

  const input = Object.freeze({
    tagName: 'span',
    attributes,
    hasText: true,
    hasChildren: true,
  });

  const snapshot = JSON.stringify(input);
  const first = classifyInlineElement(input);
  const second = classifyInlineElement(input);

  assert.deepEqual(first, second);
  assert.equal(JSON.stringify(input), snapshot);
});
