import test from 'node:test';
import assert from 'node:assert/strict';
import * as cheerio from 'cheerio';

import {
  classifyDomElement,
} from '../dist/parser/inlineAnnotations.js';

const XHTML = 'http://www.w3.org/1999/xhtml';
const EPUB = 'http://www.idpf.org/2007/ops';

function parse(body, declarations = '') {
  return cheerio.load(
    `<html xmlns="${XHTML}" ${declarations}>` +
    `<body>${body}</body></html>`,
    {
      xml: {
        xmlMode: true,
        decodeEntities: true,
        withStartIndices: false,
      },
    },
  );
}

function classify(body, declarations = '') {
  const $ = parse(body, declarations);
  const node = $('#target').get(0);

  assert.ok(node);

  return classifyDomElement(node);
}

test('LT-REG-079: classifies real XHTML emphasis', () => {
  assert.equal(
    classify('<i id="target">Text</i>').role,
    'emphasis',
  );
});

test('LT-REG-080: recognizes verified EPUB note references', () => {
  const result = classify(
    '<a id="target" epub:type="noteref" href="#n1">1</a>',
    `xmlns:epub="${EPUB}"`,
  );

  assert.equal(result.role, 'footnote-reference');
  assert.equal(result.evidence, 'explicit');
});

test('LT-REG-081: recognizes alternate EPUB prefixes', () => {
  const result = classify(
    '<a id="target" ops:type="noteref" href="#n1">1</a>',
    `xmlns:ops="${EPUB}"`,
  );

  assert.equal(result.role, 'footnote-reference');
});

test('LT-REG-082: rejects misleading EPUB prefix bindings', () => {
  const result = classify(
    '<a id="target" epub:type="noteref" href="#n1">1</a>',
    'xmlns:epub="urn:unrelated"',
  );

  assert.equal(result.role, 'reference');
});

test('LT-REG-083: rejects undeclared EPUB prefixes', () => {
  const result = classify(
    '<a id="target" epub:type="noteref" href="#n1">1</a>',
  );

  assert.equal(result.role, 'reference');
});

test('LT-REG-084: recognizes nested superscript candidates', () => {
  const result = classify(
    '<a id="target" href="#n1">' +
    '<span><sup>1</sup></span></a>',
  );

  assert.equal(result.role, 'footnote-candidate');
  assert.equal(result.evidence, 'heuristic');
});

test('LT-REG-085: distinguishes SVG links from XHTML links', () => {
  const result = classify(
    '<svg xmlns="http://www.w3.org/2000/svg">' +
    '<a id="target" href="#shape"/>' +
    '</svg>',
  );

  assert.equal(result.role, 'unknown');
});

test('LT-REG-086: recognizes real empty anchors', () => {
  const result = classify(
    '<a id="target"/>',
  );

  assert.equal(result.role, 'anchor');
});

test('LT-REG-087: recognizes real embedded resources', () => {
  const result = classify(
    '<img id="target" src="figure.png" alt="Map"/>',
  );

  assert.equal(result.role, 'resource');
});

test('LT-REG-088: DOM classification does not mutate XML', () => {
  const $ = parse(
    '<a id="target" ops:type="noteref" href="#n1">' +
    '<sup>1</sup></a>',
    `xmlns:ops="${EPUB}"`,
  );

  const node = $('#target').get(0);
  const before = $.xml();

  const first = classifyDomElement(node);
  const second = classifyDomElement(node);

  assert.deepEqual(first, second);
  assert.equal($.xml(), before);
});
