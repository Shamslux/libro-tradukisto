import test from 'node:test';
import assert from 'node:assert/strict';

import {
  EpubProcessor,
  renderSegmentPreview,
  buildTranslationUnits,
} from '../dist/index.js';

import {
  countCodePoints,
  validateTextRange,
  sliceTextRange,
  buildPassageCoordinates,
} from '../dist/alignment/textCoordinates.js';

const segment = (
  id,
  original,
  separatorBefore = '',
  passageId = 'p1',
) => ({
  id,
  original,
  separatorBefore,
  passageId,
  path: `/fixture/${id}`,
});

const processor = new EpubProcessor();

const extract = body =>
  processor.splitIntoBlocks(
    '<html xmlns="http://www.w3.org/1999/xhtml">' +
    `<body>${body}</body></html>`,
    'coordinate-fixture',
  ).flatMap(block => block.segments);

test('LT-REG-113: builds exact half-open text ranges', () => {
  const result = buildPassageCoordinates([
    segment('s1', 'He read '),
    segment('s2', 'the book'),
    segment('s3', ' yesterday.'),
  ]);

  assert.equal(result.text, 'He read the book yesterday.');
  assert.equal(result.characterCount, 27);

  assert.deepEqual(
    result.segments.map(s => s.textRange),
    [
      { start: 0, end: 8 },
      { start: 8, end: 16 },
      { start: 16, end: 27 },
    ],
  );
});

test('LT-REG-114: counts Unicode code points', () => {
  assert.equal(countCodePoints('A\u{1F600}B'), 3);
  assert.equal(countCodePoints(''), 0);
});

test('LT-REG-115: slices supplementary Unicode characters', () => {
  assert.equal(
    sliceTextRange('A\u{1F600}B', {
      start: 1,
      end: 2,
    }),
    '\u{1F600}',
  );
});

test('LT-REG-116: does not normalize combining characters', () => {
  const source = 'e\u0301';

  const result = buildPassageCoordinates([
    segment('s1', source),
  ]);

  assert.equal(result.text, source);
  assert.equal(result.characterCount, 2);
});

test('LT-REG-117: records separator coordinates independently', () => {
  const result = buildPassageCoordinates([
    segment('s1', 'First'),
    segment('s2', 'second', ' \t'),
  ]);

  assert.equal(result.text, 'First \tsecond');

  assert.deepEqual(
    result.segments[1].separatorRange,
    { start: 5, end: 7 },
  );

  assert.deepEqual(
    result.segments[1].textRange,
    { start: 7, end: 13 },
  );
});

test('LT-REG-118: preserves whitespace inside text nodes', () => {
  const result = buildPassageCoordinates([
    segment('s1', ' Before '),
    segment('s2', 'after. '),
  ]);

  assert.equal(result.text, ' Before after. ');
});

test('LT-REG-119: matches the renderer first-segment behavior', () => {
  const segments = [
    segment('s1', 'Text', '  '),
  ];

  const result = buildPassageCoordinates(segments);

  assert.equal(result.text, renderSegmentPreview(segments));

  assert.deepEqual(
    result.segments[0].separatorRange,
    { start: 0, end: 0 },
  );
});

test('LT-REG-120: supports valid zero-length ranges', () => {
  validateTextRange({ start: 2, end: 2 }, 3);

  assert.equal(
    sliceTextRange('abc', { start: 2, end: 2 }),
    '',
  );
});

test('LT-REG-121: rejects invalid text ranges', () => {
  const invalid = [
    { start: -1, end: 2 },
    { start: 2, end: 1 },
    { start: 0, end: 4 },
    { start: 0.5, end: 2 },
    { start: 0, end: Infinity },
    { start: NaN, end: 2 },
  ];

  for (const range of invalid) {
    assert.throws(
      () => validateTextRange(range, 3),
      /Invalid text range/,
    );
  }

  assert.throws(
    () => validateTextRange({ start: 0, end: 0 }, -1),
    /Invalid text range/,
  );
});

test('LT-REG-122: rejects segments from different passages', () => {
  assert.throws(
    () => buildPassageCoordinates([
      segment('s1', 'First'),
      segment('s2', 'Second', '', 'p2'),
    ]),
    /different passages/,
  );
});

test('LT-REG-123: rejects duplicate segment identifiers', () => {
  assert.throws(
    () => buildPassageCoordinates([
      segment('s1', 'First'),
      segment('s1', 'Second'),
    ]),
    /Duplicate segment ID/,
  );
});

test('LT-REG-124: rejects empty and malformed input', () => {
  assert.throws(
    () => buildPassageCoordinates([]),
    /must contain segments/,
  );

  assert.throws(
    () => buildPassageCoordinates([
      segment('', 'Text'),
    ]),
    /Segment ID must not be empty/,
  );

  assert.throws(
    () => buildPassageCoordinates([
      segment('s1', ' '),
    ]),
    /Segment text must not be empty/,
  );

  assert.throws(
    () => buildPassageCoordinates([
      segment('s1', 'Text', '', ''),
    ]),
    /Passage ID must not be empty/,
  );

  assert.throws(
    () => buildPassageCoordinates([
      segment('s1', 'First'),
      segment('s2', 'Second', 'unexpected'),
    ]),
    /Invalid segment separator/,
  );
});

test('LT-REG-125: does not mutate source segments', () => {
  const segments = Object.freeze([
    Object.freeze(segment('s1', 'First')),
    Object.freeze(segment('s2', 'second', ' ')),
  ]);

  const first = buildPassageCoordinates(segments);
  const second = buildPassageCoordinates(segments);

  assert.deepEqual(first, second);
});

test('LT-REG-126: coordinates match real XHTML linguistic units', () => {
  const segments = extract(
    '<p>T<span class="smallcaps">HE</span> ' +
    'U<span class="smallcaps">NIVERSITY OF</span> ' +
    'C<span class="smallcaps">HICAGO</span> ' +
    'P<span class="smallcaps">RESS</span>' +
    ', Chicago 60637</p>',
  );

  const result = buildPassageCoordinates(segments);
  const units = buildTranslationUnits(segments);

  assert.equal(units.length, 1);

  assert.equal(
    result.text,
    'THE UNIVERSITY OF CHICAGO PRESS, Chicago 60637',
  );

  assert.equal(result.text, units[0].text);
  assert.equal(result.characterCount, units[0].characterCount);
});

test('LT-REG-127: every coordinate recovers its exact source segment', () => {
  const segments = extract(
    '<p>Read <i>caf\u00e9 <b>\u{1F600}</b></i> ' +
    '<span>today</span>.</p>',
  );

  const result = buildPassageCoordinates(segments);

  assert.equal(result.text, renderSegmentPreview(segments));

  for (const [index, coordinate] of result.segments.entries()) {
    assert.equal(
      coordinate.segmentId,
      segments[index].id,
    );

    assert.equal(
      sliceTextRange(result.text, coordinate.textRange),
      segments[index].original,
    );

    assert.equal(
      sliceTextRange(result.text, coordinate.separatorRange),
      index === 0 ? '' : segments[index].separatorBefore,
    );
  }

  assert.equal(
    result.segments.at(-1).textRange.end,
    result.characterCount,
  );
});


test('LT-REG-188: rejects isolated Unicode surrogates in segments', () => {
  assert.throws(
    () => buildPassageCoordinates([
      segment('s1', '\uD83D'),
      segment('s2', '\uDE00'),
    ]),
    /Unicode|surrogate/i,
  );
});
