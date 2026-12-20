import test from 'node:test';
import assert from 'node:assert/strict';

import {
  EpubProcessor,
} from '../dist/index.js';

import {
  buildPassageCoordinates,
  sliceTextRange,
} from '../dist/alignment/textCoordinates.js';

import {
  projectAnnotations,
} from '../dist/alignment/annotationProjection.js';

import {
  runAlignment,
} from '../dist/alignment/alignmentContract.js';

import {
  deterministicAlignment,
} from '../dist/alignment/deterministicAlignment.js';

const processor = new EpubProcessor();

function fixture(body, translatedText) {
  const source =
    '<html xmlns="http://www.w3.org/1999/xhtml">' +
    `<body>${body}</body></html>`;

  const chapterId = 'deterministic-fixture';

  const segments = processor.splitIntoBlocks(
    source,
    chapterId,
  ).flatMap(block => block.segments);

  const passage = buildPassageCoordinates(segments);

  const annotations = processor.extractInlineAnnotations(
    source,
    chapterId,
  );

  return {
    passage,
    translatedText,
    projections: projectAnnotations(
      passage,
      annotations,
    ),
  };
}

async function align(body, target) {
  const request = fixture(body, target);

  return runAlignment(
    request,
    deterministicAlignment,
  );
}

test('LT-REG-164: preserves identical passage coordinates', async () => {
  const result = await align(
    '<p>Read <i>this</i> book.</p>',
    'Read this book.',
  );

  assert.equal(result.decisions[0].status, 'matched');

  assert.deepEqual(
    result.decisions[0].candidate.targetRange,
    { start: 5, end: 9 },
  );
});

test('LT-REG-165: finds unchanged proper names', async () => {
  const result = await align(
    '<p>Written by <i>Benjamin Gladd</i>.</p>',
    'Escrito por Benjamin Gladd.',
  );

  const [decision] = result.decisions;

  assert.equal(decision.status, 'matched');

  assert.deepEqual(
    decision.candidate.targetRange,
    { start: 12, end: 26 },
  );
});

test('LT-REG-166: finds unchanged identifiers', async () => {
  const target = 'Identificador: 9780226890000.';

  const result = await align(
    '<p>ISBN <b>9780226890000</b>.</p>',
    target,
  );

  const [decision] = result.decisions;

  assert.equal(decision.status, 'matched');

  assert.equal(
    sliceTextRange(
      target,
      decision.candidate.targetRange,
    ),
    '9780226890000',
  );
});

test('LT-REG-167: reports repeated occurrences', async () => {
  const result = await align(
    '<p>Meet <i>John</i>.</p>',
    'John falou com John.',
  );

  const [decision] = result.decisions;

  assert.equal(decision.status, 'ambiguous');
  assert.equal(decision.candidates.length, 2);
});

test('LT-REG-168: refuses invented semantic correspondence', async () => {
  const result = await align(
    '<p>He did <b>not</b> take the book.</p>',
    'Ele n\u00e3o levou o livro.',
  );

  assert.equal(
    result.decisions[0].status,
    'unresolved',
  );
});

test('LT-REG-169: refuses partial target words', async () => {
  const result = await align(
    '<p>See <i>art</i>.</p>',
    'Veja cartografia.',
  );

  assert.equal(
    result.decisions[0].status,
    'unresolved',
  );
});

test('LT-REG-170: refuses partial source words', async () => {
  const result = await align(
    '<p>C<i>at</i>.</p>',
    'at home.',
  );

  assert.equal(
    result.decisions[0].status,
    'unresolved',
  );
});

test('LT-REG-171: does not silently ignore case', async () => {
  const result = await align(
    '<p>Meet <i>John</i>.</p>',
    'Encontre john.',
  );

  assert.equal(
    result.decisions[0].status,
    'unresolved',
  );
});

test('LT-REG-172: preserves anchors in identical passages', async () => {
  const result = await align(
    '<p>A<a id="page1"/>B</p>',
    'AB',
  );

  const [decision] = result.decisions;

  assert.equal(decision.status, 'matched');

  assert.deepEqual(
    decision.candidate.targetRange,
    { start: 1, end: 1 },
  );
});

test('LT-REG-173: refuses guessed anchor positions', async () => {
  const result = await align(
    '<p>A<a id="page1"/>B</p>',
    'XYZ',
  );

  assert.equal(
    result.decisions[0].status,
    'unresolved',
  );
});

test('LT-REG-174: retains unresolved source projections', async () => {
  const result = await align(
    '<p>Before<span> </span>after.</p>',
    'Antes depois.',
  );

  assert.equal(
    result.decisions[0].status,
    'unresolved',
  );
});

test('LT-REG-175: counts supplementary Unicode characters', async () => {
  const result = await align(
    '<p>A <i>John</i>.</p>',
    '\u{1F600} John.',
  );

  const [decision] = result.decisions;

  assert.equal(decision.status, 'matched');

  assert.deepEqual(
    decision.candidate.targetRange,
    { start: 2, end: 6 },
  );
});

test('LT-REG-176: refuses splitting combining sequences', async () => {
  const result = await align(
    '<p><i>e</i>\u0301</p>',
    'e\u0301',
  );

  assert.equal(
    result.decisions[0].status,
    'unresolved',
  );
});

test('LT-REG-177: refuses splitting emoji graphemes', async () => {
  const result = await align(
    '<p><i>\u{1F469}</i>\u200D\u{1F4BB}</p>',
    '\u{1F469}\u200D\u{1F4BB}',
  );

  assert.equal(
    result.decisions[0].status,
    'unresolved',
  );
});

test('LT-REG-178: does not normalize distinct source sequences', async () => {
  const result = await align(
    '<p>Read <i>caf\u00e9</i>.</p>',
    'Leia cafe\u0301.',
  );

  assert.equal(
    result.decisions[0].status,
    'unresolved',
  );
});

const multilingualCases = [
  {
    id: 179,
    name: 'Cyrillic',
    fragment: '\u041c\u043e\u0441\u043a\u0432\u0430',
  },
  {
    id: 180,
    name: 'Hebrew',
    fragment: '\u05e9\u05dc\u05d5\u05dd',
  },
  {
    id: 181,
    name: 'Arabic',
    fragment: '\u0633\u0644\u0627\u0645',
  },
  {
    id: 182,
    name: 'Japanese',
    fragment: '\u6771\u4eac',
  },
  {
    id: 183,
    name: 'Chinese',
    fragment: '\u5317\u4eac',
  },
  {
    id: 184,
    name: 'Esperanto',
    fragment: '\u011dis',
  },
];

for (const item of multilingualCases) {
  test(
    `LT-REG-${item.id}: supports ${item.name} exact matches`,
    async () => {
      const target = `Target: ${item.fragment}.`;

      const result = await align(
        `<p>Source: <i>${item.fragment}</i>.</p>`,
        target,
      );

      const [decision] = result.decisions;

      assert.equal(decision.status, 'matched');

      assert.equal(
        sliceTextRange(
          target,
          decision.candidate.targetRange,
        ),
        item.fragment,
      );
    },
  );
}

test('LT-REG-185: preserves nested annotation decisions', async () => {
  const result = await align(
    '<p>Read <i>this <b>book</b></i>.</p>',
    'Read this book.',
  );

  assert.equal(result.decisions.length, 2);

  assert.ok(
    result.decisions.every(
      decision => decision.status === 'matched',
    ),
  );
});

test('LT-REG-186: handles passages without annotations', async () => {
  const result = await align(
    '<p>Hello.</p>',
    'Ola.',
  );

  assert.deepEqual(result.decisions, []);
});

test('LT-REG-187: produces deterministic results without mutation', async () => {
  const request = fixture(
    '<p>Meet <i>John</i>.</p>',
    'John falou com John.',
  );

  const before = JSON.stringify(request);

  const first = await runAlignment(
    request,
    deterministicAlignment,
  );

  const second = await runAlignment(
    request,
    deterministicAlignment,
  );

  assert.deepEqual(first, second);

  assert.equal(
    JSON.stringify(request),
    before,
  );
});


test('LT-REG-189: rejects malformed Unicode in deterministic alignment', () => {
  const request = {
    passage: {
      passageId: 'p1',
      text: '\uDE00',
      characterCount: 1,
      segments: [],
    },
    translatedText: '\u{1F600} X',
    projections: [{
      annotation: {
        id: 'annotation-1',
        passageId: 'p1',
        sourceText: '\uDE00',
      },
      status: 'resolved',
      sourceRange: { start: 0, end: 1 },
    }],
  };

  assert.throws(
    () => deterministicAlignment.align(request),
    /Unicode|surrogate/i,
  );
});
