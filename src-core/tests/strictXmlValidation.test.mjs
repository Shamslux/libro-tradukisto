import test from 'node:test';
import assert from 'node:assert/strict';

import {
  validateStrictXml,
} from '../dist/reconstruction/strictXmlValidation.js';

const prefix =
  '<html xmlns="http://www.w3.org/1999/xhtml"><body>';

const suffix = '</body></html>';

function accepted(document) {
  assert.doesNotThrow(
    () => validateStrictXml(document),
  );
}

function rejected(document) {
  assert.throws(
    () => validateStrictXml(document),
    /Strict XML validation failed/i,
  );
}

test('LT-REG-413: accepts well-formed XHTML', () => {
  accepted(prefix + '<p>Alpha</p>' + suffix);
});

test('LT-REG-414: accepts XML declarations and comments', () => {
  accepted(
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<!-- chapter -->\n' +
    prefix + '<p>Alpha</p>' + suffix,
  );
});

test('LT-REG-415: accepts predefined XML entities', () => {
  accepted(
    prefix +
    '<p>&amp; &lt; &gt; &quot; &apos;</p>' +
    suffix,
  );
});

test('LT-REG-416: accepts valid numeric character references', () => {
  accepted(
    prefix +
    '<p>&#65; &#x1F600; &#xD;</p>' +
    suffix,
  );
});

test('LT-REG-417: accepts multilingual and supplementary Unicode', () => {
  accepted(
    prefix +
    '<p>Esperanto: \u0109 \u011D \u015D. ' +
    '\u05E9\u05DC\u05D5\u05DD ' +
    '\u65E5\u672C\u8A9E \u{1F600}</p>' +
    suffix,
  );
});

test('LT-REG-418: accepts declared namespace prefixes', () => {
  accepted(
    '<html xmlns="http://www.w3.org/1999/xhtml" ' +
    'xmlns:epub="http://www.idpf.org/2007/ops">' +
    '<body><a epub:type="noteref" href="#n1">1</a>' +
    '</body></html>',
  );
});

test('LT-REG-419: accepts simple HTML doctype', () => {
  accepted(
    '<!DOCTYPE html>\n' +
    prefix + '<p>Alpha</p>' + suffix,
  );
});

test('LT-REG-420: accepts external doctype without resolving it', () => {
  accepted(
    '<!DOCTYPE html PUBLIC ' +
    '"-//W3C//DTD XHTML 1.1//EN" ' +
    '"https://example.invalid/xhtml11.dtd">\n' +
    prefix + '<p>Alpha</p>' + suffix,
  );
});

test('LT-REG-421: rejects mismatched closing tags', () => {
  rejected(
    prefix + '<p><i>Alpha</b></p>' + suffix,
  );
});

test('LT-REG-422: rejects unclosed elements', () => {
  rejected(
    prefix + '<p>Alpha' + suffix,
  );
});

test('LT-REG-423: rejects multiple document roots', () => {
  rejected('<root/><another/>');
});

test('LT-REG-424: rejects duplicate attributes', () => {
  rejected(
    prefix + '<p id="a" id="b">Alpha</p>' + suffix,
  );
});

test('LT-REG-425: rejects unquoted attribute values', () => {
  rejected(
    prefix + '<p id=a>Alpha</p>' + suffix,
  );
});

test('LT-REG-426: rejects attributes without values', () => {
  rejected(
    prefix + '<p hidden>Alpha</p>' + suffix,
  );
});

test('LT-REG-427: rejects undeclared entity references', () => {
  rejected(
    prefix + '<p>&unknown;</p>' + suffix,
  );
});

test('LT-REG-428: rejects unescaped ampersands', () => {
  rejected(
    prefix + '<p>A & B</p>' + suffix,
  );
});

test('LT-REG-429: rejects undeclared element namespace prefixes', () => {
  rejected(
    prefix + '<unknown:p>Alpha</unknown:p>' + suffix,
  );
});

test('LT-REG-430: rejects undeclared attribute namespace prefixes', () => {
  rejected(
    prefix + '<p unknown:id="a">Alpha</p>' + suffix,
  );
});

test('LT-REG-431: rejects invalid literal XML characters', () => {
  rejected(
    prefix + '<p>Alpha\u0000</p>' + suffix,
  );
});

test('LT-REG-432: rejects invalid numeric XML references', () => {
  rejected(
    prefix + '<p>&#0;</p>' + suffix,
  );
});

test('LT-REG-433: rejects isolated Unicode surrogates', () => {
  rejected(
    prefix + '<p>\uD800</p>' + suffix,
  );
});

test('LT-REG-434: rejects internal DTD subsets by policy', () => {
  rejected(
    '<!DOCTYPE html [<!ENTITY custom "Alpha">]>' +
    prefix + '<p>Alpha</p>' + suffix,
  );
});

test('LT-REG-435: rejects XML 1.1 by policy', () => {
  rejected(
    '<?xml version="1.1"?>' +
    prefix + '<p>Alpha</p>' + suffix,
  );
});

test('LT-REG-436: rejects text outside the document root', () => {
  rejected(
    'Unexpected text' +
    prefix + '<p>Alpha</p>' + suffix,
  );
});
