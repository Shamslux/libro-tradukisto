import test from 'node:test';
import assert from 'node:assert/strict';

import {
  planTranslationBatches,
  validateTranslationResponse,
  translateUnits,
} from '../dist/translation/translationTransport.js';

import {
  buildTranslationUnits,
} from '../dist/parser/translationUnits.js';

import {
  EpubProcessor,
} from '../dist/parser/epubProcessor.js';

function unit(id, text) {
  return {
    id,
    passageId: id,
    text,
    segmentIds: [`${id}::segment`],
    characterCount: Array.from(text).length,
    exceedsLimit: false,
  };
}

function response(sources) {
  return {
    translations: sources.map(source => ({
      id: source.id,
      translatedText: `Translated: ${source.text}`,
    })),
  };
}

test('LT-REG-034: sends complete linguistic passages', () => {
  const units = [unit('u1', 'The university press.')];
  assert.deepEqual(planTranslationBatches(units), [[{
    id: 'u1',
    text: 'The university press.',
  }]]);
});

test('LT-REG-035: respects maximum units per batch', () => {
  const units = Array.from(
    { length: 101 },
    (_, i) => unit(`u${i}`, 'Text'),
  );

  assert.deepEqual(
    planTranslationBatches(units).map(batch => batch.length),
    [100, 1],
  );
});

test('LT-REG-036: respects aggregate character limit', () => {
  const units = Array.from(
    { length: 11 },
    (_, i) => unit(`u${i}`, 'x'.repeat(2500)),
  );

  assert.deepEqual(
    planTranslationBatches(units).map(batch => batch.length),
    [10, 1],
  );
});

test('LT-REG-037: rejects oversized passages without splitting', () => {
  assert.throws(
    () => planTranslationBatches([
      unit('u1', 'x'.repeat(2501)),
    ]),
    /Oversized/,
  );
});

test('LT-REG-038: rejects duplicate unit identifiers', () => {
  assert.throws(
    () => planTranslationBatches([
      unit('u1', 'First'),
      unit('u1', 'Second'),
    ]),
    /Duplicate/,
  );
});

test('LT-REG-039: rejects empty source text', () => {
  assert.throws(
    () => planTranslationBatches([unit('u1', '  ')]),
    /Invalid/,
  );
});

test('LT-REG-040: counts Unicode code points', () => {
  const units = [unit('u1', 'A😀B')];

  const batches = planTranslationBatches(units, {
    maxUnits: 1,
    maxCharacters: 3,
    maxUnitCharacters: 3,
  });

  assert.equal(batches[0][0].text, 'A😀B');
});

test('LT-REG-041: restores source response ordering', () => {
  const sources = [
    { id: 'u1', text: 'First' },
    { id: 'u2', text: 'Second' },
  ];

  const result = response(sources);
  result.translations.reverse();

  assert.deepEqual(
    validateTranslationResponse(sources, result)
      .map(item => item.id),
    ['u1', 'u2'],
  );
});

test('LT-REG-042: rejects missing translations', () => {
  assert.throws(
    () => validateTranslationResponse(
      [{ id: 'u1', text: 'First' }],
      { translations: [] },
    ),
    /count/,
  );
});

test('LT-REG-043: rejects unexpected response IDs', () => {
  assert.throws(
    () => validateTranslationResponse(
      [{ id: 'u1', text: 'First' }],
      { translations: [
        { id: 'unknown', translatedText: 'Text' },
      ] },
    ),
    /entry/,
  );
});

test('LT-REG-044: rejects duplicate response IDs', () => {
  assert.throws(
    () => validateTranslationResponse(
      [
        { id: 'u1', text: 'First' },
        { id: 'u2', text: 'Second' },
      ],
      { translations: [
        { id: 'u1', translatedText: 'Text' },
        { id: 'u1', translatedText: 'Text' },
      ] },
    ),
    /entry/,
  );
});

test('LT-REG-045: rejects empty translated text', () => {
  assert.throws(
    () => validateTranslationResponse(
      [{ id: 'u1', text: 'First' }],
      { translations: [
        { id: 'u1', translatedText: '  ' },
      ] },
    ),
    /entry/,
  );
});

test('LT-REG-046: translates through injected transport', async () => {
  let calls = 0;

  const result = await translateUnits(
    [unit('u1', 'First'), unit('u2', 'Second')],
    async sources => {
      calls++;
      return response(sources);
    },
    {
      maxUnits: 1,
      maxCharacters: 25000,
      maxUnitCharacters: 2500,
    },
  );

  assert.equal(calls, 2);
  assert.equal(result.length, 2);
  assert.equal(result[1].translatedText, 'Translated: Second');
});

test('LT-REG-047: does not dispatch invalid plans', async () => {
  let calls = 0;

  await assert.rejects(
    translateUnits(
      [
        unit('u1', 'Valid'),
        unit('u2', 'x'.repeat(2501)),
      ],
      async sources => {
        calls++;
        return response(sources);
      },
    ),
    /Oversized/,
  );

  assert.equal(calls, 0);
});

test('LT-REG-048: sends recomposed XHTML text to transport', async () => {
  const source = [
    '<html xmlns="http://www.w3.org/1999/xhtml">',
    '<body><p><a id="page_iv"></a>',
    'T<span class="smallcaps">HE</span>',
    ' U<span class="smallcaps">NIVERSITY OF</span>',
    ' C<span class="smallcaps">HICAGO</span>',
    ' P<span class="smallcaps">RESS</span>',
    ', Chicago 60637</p></body></html>',
  ].join('');

  const processor = new EpubProcessor();
  const blocks = processor.splitIntoBlocks(source, 'fixture');
  const segments = blocks.flatMap(block => block.segments);
  const units = buildTranslationUnits(segments);

  const received = [];

  const results = await translateUnits(
    units,
    async sources => {
      received.push(...sources);
      return response(sources);
    },
  );

  assert.equal(segments.length, 9);
  assert.equal(received.length, 1);
  assert.equal(results.length, 1);

  assert.equal(
    received[0].text,
    'THE UNIVERSITY OF CHICAGO PRESS, Chicago 60637',
  );
});
