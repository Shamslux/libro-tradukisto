import test from 'node:test';
import assert from 'node:assert/strict';

import {
  EpubProcessor,
  buildTranslationUnits,
} from '../dist/index.js';

const processor = new EpubProcessor();
const chapterId = 'linguistic-regression';

const document = body =>
  `<html xmlns="http://www.w3.org/1999/xhtml"><body>${body}</body></html>`;

const segments = body =>
  processor
    .splitIntoBlocks(document(body), chapterId)
    .flatMap(block => block.segments);

const units = (body, limit) =>
  buildTranslationUnits(segments(body), limit);

test('LT-REG-021: recomposes fragmented words', () => {
  const result = units(
    '<p>T<span>HE</span> U<span>NIVERSITY OF</span> C<span>HICAGO</span> P<span>RESS</span>, Chicago 60637</p>'
  );

  assert.equal(result.length, 1);
  assert.equal(
    result[0].text,
    'THE UNIVERSITY OF CHICAGO PRESS, Chicago 60637'
  );
});

test('LT-REG-022: recomposes sentences containing italics', () => {
  const result = units(
    '<p>He read <i>the book</i> yesterday.</p>'
  );

  assert.equal(result.length, 1);
  assert.equal(result[0].text, 'He read the book yesterday.');
});

test('LT-REG-023: recomposes sentences containing bold text', () => {
  const result = units(
    '<p>This is <b>very important</b> indeed.</p>'
  );

  assert.equal(result.length, 1);
  assert.equal(result[0].text, 'This is very important indeed.');
});

test('LT-REG-024: keeps independent paragraphs separate', () => {
  const result = units('<p>First.</p><p>Second.</p>');

  assert.deepEqual(
    result.map(unit => unit.text),
    ['First.', 'Second.']
  );
});

test('LT-REG-025: retains source footnote text and segment association', () => {
  const body =
    '<p>Some text<a href="#note1"><sup>1</sup></a> continues.</p>';

  const source = segments(body);
  const result = buildTranslationUnits(source);

  assert.equal(result.length, 1);
  assert.equal(result[0].text, 'Some text1 continues.');

  const note = source.find(segment => segment.original === '1');

  assert.ok(note);
  assert.ok(result[0].segmentIds.includes(note.id));
});

test('LT-REG-026: maps every original segment exactly once', () => {
  const source = segments(
    '<p>One <i>two</i> three.</p><p>Four.</p>'
  );

  const snapshot = JSON.stringify(source);
  const result = buildTranslationUnits(source);

  assert.deepEqual(
    result.flatMap(unit => unit.segmentIds),
    source.map(segment => segment.id)
  );

  assert.equal(JSON.stringify(source), snapshot);
});

test('LT-REG-027: generates deterministic unique unit IDs', () => {
  const body = '<p>One.</p><p>Two.</p>';
  const first = units(body);
  const second = units(body);

  assert.deepEqual(first, second);
  assert.equal(
    new Set(first.map(unit => unit.id)).size,
    first.length
  );
});

test('LT-REG-028: preserves inline whitespace and Unicode', () => {
  const result = units(
    '<p><b>Olá</b> <i>mundo</i> 😀</p>'
  );

  assert.equal(result[0].text, 'Olá mundo 😀');
  assert.equal(
    result[0].characterCount,
    Array.from('Olá mundo 😀').length
  );
});

test('LT-REG-029: flags oversized passages without splitting them', () => {
  const result = units(
    '<p>1234567890</p><p>Short</p>',
    5
  );

  assert.equal(result.length, 2);
  assert.equal(result[0].text, '1234567890');
  assert.equal(result[0].characterCount, 10);
  assert.equal(result[0].exceedsLimit, true);
  assert.equal(result[1].exceedsLimit, false);
});

test('LT-REG-030: preserves heading and paragraph boundaries', () => {
  const result = units(
    '<h1>Heading</h1><p>First paragraph.</p><h2>Subtitle</h2><p>Second paragraph.</p>'
  );

  assert.deepEqual(
    result.map(unit => unit.text),
    [
      'Heading',
      'First paragraph.',
      'Subtitle',
      'Second paragraph.',
    ]
  );
});

test('LT-REG-031: rejects duplicate structural segment IDs', () => {
  const source = segments('<p>Text.</p>');

  assert.throws(
    () => buildTranslationUnits([source[0], source[0]]),
    /Duplicate source segment/
  );
});

test('LT-REG-032: rejects invalid limits', () => {
  assert.throws(
    () => units('<p>Text.</p>', 0),
    /positive integer/
  );
});

test('LT-REG-033: handles empty input', () => {
  assert.deepEqual(buildTranslationUnits([]), []);
});
