import test from 'node:test';
import assert from 'node:assert/strict';
import * as cheerio from 'cheerio';

import {
  XML_NAMESPACE,
  XMLNS_NAMESPACE,
  EPUB_NAMESPACE,
  XHTML_NAMESPACE,
  resolveNamespacePrefix,
  resolveElementNamespace,
  resolveAttributeNamespace,
  readNamespacedAttribute,
} from '../dist/parser/xmlNamespaces.js';

const SVG_NAMESPACE =
  'http://www.w3.org/2000/svg';

function parse(source) {
  return cheerio.load(source, {
    xml: {
      xmlMode: true,
      decodeEntities: true,
      withStartIndices: false,
    },
  });
}

function element(source, id = 'target') {
  const $ = parse(source);
  const node = $(`[id="${id}"]`).get(0);

  assert.ok(node);

  return node;
}

test('LT-REG-065: resolves local default namespace', () => {
  const node = element(
    `<p xmlns="${XHTML_NAMESPACE}" id="target"/>`
  );

  assert.equal(
    resolveElementNamespace(node),
    XHTML_NAMESPACE,
  );
});

test('LT-REG-066: resolves inherited default namespace', () => {
  const node = element(
    `<html xmlns="${XHTML_NAMESPACE}">` +
    '<body><p><i id="target">Text</i></p></body>' +
    '</html>'
  );

  assert.equal(
    resolveElementNamespace(node),
    XHTML_NAMESPACE,
  );
});

test('LT-REG-067: resolves nested namespace overrides', () => {
  const node = element(
    `<html xmlns="${XHTML_NAMESPACE}">` +
    `<svg xmlns="${SVG_NAMESPACE}">` +
    '<a id="target" href="#shape"/>' +
    '</svg></html>'
  );

  assert.equal(
    resolveElementNamespace(node),
    SVG_NAMESPACE,
  );
});

test('LT-REG-068: resolves explicitly prefixed elements', () => {
  const node = element(
    `<root xmlns:h="${XHTML_NAMESPACE}">` +
    '<h:em id="target">Text</h:em>' +
    '</root>'
  );

  assert.equal(
    resolveElementNamespace(node),
    XHTML_NAMESPACE,
  );
});

test('LT-REG-069: respects prefix shadowing', () => {
  const node = element(
    `<root xmlns:x="${XHTML_NAMESPACE}">` +
    `<group xmlns:x="${SVG_NAMESPACE}">` +
    '<x:a id="target"/>' +
    '</group></root>'
  );

  assert.equal(
    resolveElementNamespace(node),
    SVG_NAMESPACE,
  );
});

test('LT-REG-070: respects default namespace reset', () => {
  const node = element(
    `<html xmlns="${XHTML_NAMESPACE}">` +
    '<group xmlns=""><a id="target"/></group>' +
    '</html>'
  );

  assert.equal(
    resolveElementNamespace(node),
    undefined,
  );
});

test('LT-REG-071: leaves undeclared prefixes unresolved', () => {
  const node = element(
    '<root><x:em id="target"/></root>'
  );

  assert.equal(
    resolveElementNamespace(node),
    undefined,
  );
});

test('LT-REG-072: supports namespace-free documents', () => {
  const node = element(
    '<html><body><p id="target"/></body></html>'
  );

  assert.equal(
    resolveElementNamespace(node),
    undefined,
  );
});

test('LT-REG-073: default namespaces do not apply to attributes', () => {
  const node = element(
    `<a xmlns="${XHTML_NAMESPACE}" ` +
    'id="target" href="#note1"/>'
  );

  assert.equal(
    resolveAttributeNamespace(node, 'href'),
    undefined,
  );
});

test('LT-REG-074: resolves EPUB attribute namespace', () => {
  const node = element(
    `<html xmlns:epub="${EPUB_NAMESPACE}">` +
    '<a id="target" epub:type="noteref"/>' +
    '</html>'
  );

  assert.equal(
    resolveAttributeNamespace(node, 'epub:type'),
    EPUB_NAMESPACE,
  );

  assert.equal(
    readNamespacedAttribute(
      node,
      EPUB_NAMESPACE,
      'type',
    ),
    'noteref',
  );
});

test('LT-REG-075: supports alternative EPUB prefixes', () => {
  const node = element(
    `<html xmlns:ops="${EPUB_NAMESPACE}">` +
    '<a id="target" ops:type="noteref"/>' +
    '</html>'
  );

  assert.equal(
    readNamespacedAttribute(
      node,
      EPUB_NAMESPACE,
      'type',
    ),
    'noteref',
  );
});

test('LT-REG-076: rejects misleading EPUB prefix bindings', () => {
  const node = element(
    '<root xmlns:epub="urn:unrelated">' +
    '<a id="target" epub:type="noteref"/>' +
    '</root>'
  );

  assert.equal(
    readNamespacedAttribute(
      node,
      EPUB_NAMESPACE,
      'type',
    ),
    undefined,
  );
});

test('LT-REG-077: recognizes reserved XML namespaces', () => {
  const node = element(
    '<p id="target" xml:lang="en"/>'
  );

  assert.equal(
    resolveNamespacePrefix(node, 'xml'),
    XML_NAMESPACE,
  );

  assert.equal(
    resolveAttributeNamespace(node, 'xml:lang'),
    XML_NAMESPACE,
  );

  assert.equal(
    resolveAttributeNamespace(node, 'xmlns'),
    XMLNS_NAMESPACE,
  );

  assert.equal(
    resolveAttributeNamespace(node, 'xmlns:epub'),
    XMLNS_NAMESPACE,
  );
});

test('LT-REG-078: namespace resolution does not mutate XML', () => {
  const $ = parse(
    `<html xmlns="${XHTML_NAMESPACE}" ` +
    `xmlns:epub="${EPUB_NAMESPACE}">` +
    '<a id="target" epub:type="noteref"/>' +
    '</html>'
  );

  const node = $('#target').get(0);
  const before = $.xml();

  resolveElementNamespace(node);

  readNamespacedAttribute(
    node,
    EPUB_NAMESPACE,
    'type',
  );

  assert.equal($.xml(), before);
});
