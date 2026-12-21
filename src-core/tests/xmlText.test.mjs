import test from 'node:test';
import assert from 'node:assert/strict';

import {
  serializeXmlText,
} from '../dist/reconstruction/xmlText.js';

test('LT-REG-335: preserves plain text', () => {
  assert.equal(
    serializeXmlText('Plain text.'),
    'Plain text.',
  );
});

test('LT-REG-336: accepts empty text', () => {
  assert.equal(
    serializeXmlText(''),
    '',
  );
});

test('LT-REG-337: escapes ampersands', () => {
  assert.equal(
    serializeXmlText('Tom & Jerry'),
    'Tom &amp; Jerry',
  );
});

test('LT-REG-338: escapes angle brackets', () => {
  assert.equal(
    serializeXmlText('2 < 3 > 1'),
    '2 &lt; 3 &gt; 1',
  );
});

test('LT-REG-339: preserves quotes in character content', () => {
  const text = `"Hello" and 'world'`;

  assert.equal(
    serializeXmlText(text),
    text,
  );
});

test('LT-REG-340: preserves literal entity-like text', () => {
  assert.equal(
    serializeXmlText('&amp; &lt; &#65; &#x41;'),
    '&amp;amp; &amp;lt; &amp;#65; &amp;#x41;',
  );
});

test('LT-REG-341: serializes markup as literal text', () => {
  assert.equal(
    serializeXmlText('<script>alert("x")</script>'),
    '&lt;script&gt;alert("x")&lt;/script&gt;',
  );
});

test('LT-REG-342: preserves multilingual Unicode', () => {
  const text =
    'Portugu\u00EAs ' +
    'Esperanto \u0109\u011D\u015D ' +
    '\u05E9\u05DC\u05D5\u05DD ' +
    '\u65E5\u672C\u8A9E ' +
    'e\u0301';

  assert.equal(
    serializeXmlText(text),
    text,
  );
});

test('LT-REG-343: preserves supplementary Unicode characters', () => {
  const text =
    'A\u{1F600}\u{1F680}\u{10000}\u{10FFFF}B';

  assert.equal(
    serializeXmlText(text),
    text,
  );
});

test('LT-REG-344: preserves spaces tabs and LF', () => {
  const text = '  Alpha\tBravo\nCharlie  ';

  assert.equal(
    serializeXmlText(text),
    text,
  );
});

test('LT-REG-345: preserves CR through XML character references', () => {
  assert.equal(
    serializeXmlText('A\rB\r\nC'),
    'A&#xD;B&#xD;\nC',
  );
});

test('LT-REG-346: prevents literal CDATA closing sequences', () => {
  assert.equal(
    serializeXmlText('Before ]]> after'),
    'Before ]]&gt; after',
  );
});

test('LT-REG-347: rejects prohibited XML control characters', () => {
  const invalidCodePoints = [
    ...Array.from({ length: 9 }, (_, index) => index),
    0x0B,
    0x0C,
    ...Array.from(
      { length: 18 },
      (_, index) => index + 0x0E,
    ),
  ];

  for (const codePoint of invalidCodePoints) {
    const text =
      'Before' +
      String.fromCodePoint(codePoint) +
      'After';

    assert.throws(
      () => serializeXmlText(text),
      /Invalid XML character/i,
      `U+${codePoint.toString(16).toUpperCase()}`,
    );
  }
});

test('LT-REG-348: rejects prohibited BMP noncharacters', () => {
  for (const text of ['\uFFFE', '\uFFFF']) {
    assert.throws(
      () => serializeXmlText(text),
      /Invalid XML character/i,
    );
  }
});

test('LT-REG-349: rejects isolated Unicode surrogates', () => {
  const invalid = [
    '\uD800',
    '\uDBFF',
    '\uDC00',
    '\uDFFF',
    'A\uD800B',
    '\uDC00\uD800',
  ];

  for (const text of invalid) {
    assert.throws(
      () => serializeXmlText(text),
      /Invalid XML character/i,
    );
  }
});

test('LT-REG-350: serializes deterministically', () => {
  const text =
    'A & B < C > D\r\n\u{1F600}';

  const expected =
    'A &amp; B &lt; C &gt; D&#xD;\n\u{1F600}';

  for (let index = 0; index < 5; index += 1) {
    assert.equal(
      serializeXmlText(text),
      expected,
    );
  }
});
