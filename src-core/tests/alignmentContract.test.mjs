import test from 'node:test';
import assert from 'node:assert/strict';

import {
  EpubProcessor,
} from '../dist/index.js';

import {
  buildPassageCoordinates,
} from '../dist/alignment/textCoordinates.js';

import {
  projectAnnotations,
} from '../dist/alignment/annotationProjection.js';

import {
  validateAlignmentResult,
  runAlignment,
} from '../dist/alignment/alignmentContract.js';

const processor = new EpubProcessor();

const fixture = (
  body = '<p>He did <b>not</b> take the book.</p>',
  translatedText = 'Ele n\u00e3o levou o livro.',
) => {
  const source =
    '<html xmlns="http://www.w3.org/1999/xhtml">' +
    `<body>${body}</body></html>`;

  const chapterId = 'alignment-contract-fixture';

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
    projections: projectAnnotations(passage, annotations),
    sourceLanguage: 'en',
    targetLanguage: 'pt-BR',
  };
};

const candidate = (
  start = 4,
  end = 7,
  evidence = 'Fixture correspondence',
) => ({
  targetRange: { start, end },
  evidence,
});

const matched = (
  request,
  proposed = candidate(),
) => ({
  annotationId: request.projections[0].annotation.id,
  status: 'matched',
  candidate: proposed,
});

const unresolved = (
  request,
  reason = 'Insufficient evidence',
) => ({
  annotationId: request.projections[0].annotation.id,
  status: 'unresolved',
  reason,
});

const ambiguous = (
  request,
  candidates,
) => ({
  annotationId: request.projections[0].annotation.id,
  status: 'ambiguous',
  candidates,
});

const result = (
  decisions,
  strategyId = 'fixture-strategy',
) => ({
  strategyId,
  decisions,
});

test('LT-REG-144: accepts a proposed alignment', () => {
  const request = fixture();

  assert.doesNotThrow(() =>
    validateAlignmentResult(
      request,
      result([matched(request)]),
    )
  );
});

test('LT-REG-145: accepts explicitly unresolved decisions', () => {
  const request = fixture();

  validateAlignmentResult(
    request,
    result([unresolved(request)]),
  );
});

test('LT-REG-146: accepts distinct ambiguous candidates', () => {
  const request = fixture();

  validateAlignmentResult(
    request,
    result([
      ambiguous(request, [
        candidate(4, 7),
        candidate(8, 13),
      ]),
    ]),
  );
});

test('LT-REG-147: rejects missing decisions', () => {
  const request = fixture();

  assert.throws(
    () => validateAlignmentResult(request, result([])),
    /Incorrect alignment decision count/,
  );
});

test('LT-REG-148: rejects unknown annotation identifiers', () => {
  const request = fixture();

  assert.throws(
    () => validateAlignmentResult(
      request,
      result([{
        ...matched(request),
        annotationId: 'unknown',
      }]),
    ),
    /Unexpected alignment annotation ID/,
  );
});

test('LT-REG-149: rejects duplicate alignment decisions', () => {
  const request = fixture(
    '<p><b>One</b> <i>two</i>.</p>',
    'Um dois.',
  );

  const decision = matched(request, candidate(0, 2));

  assert.throws(
    () => validateAlignmentResult(
      request,
      result([decision, decision]),
    ),
    /Duplicate alignment decision/,
  );
});

test('LT-REG-150: rejects duplicate source projections', () => {
  const request = fixture();

  const invalid = {
    ...request,
    projections: [
      request.projections[0],
      request.projections[0],
    ],
  };

  assert.throws(
    () => validateAlignmentResult(
      invalid,
      result([matched(request)]),
    ),
    /Duplicate projection ID/,
  );
});

test('LT-REG-151: rejects invalid target coordinates', () => {
  const request = fixture();

  for (const proposed of [
    candidate(-1, 2),
    candidate(4, 3),
    candidate(0, 1000),
    candidate(0.5, 2),
  ]) {
    assert.throws(
      () => validateAlignmentResult(
        request,
        result([matched(request, proposed)]),
      ),
      /Invalid text range/,
    );
  }
});

test('LT-REG-152: requires explicit candidate evidence', () => {
  const request = fixture();

  assert.throws(
    () => validateAlignmentResult(
      request,
      result([
        matched(request, candidate(4, 7, ' ')),
      ]),
    ),
    /Candidate evidence must not be empty/,
  );
});

test('LT-REG-153: requires reasons for unresolved decisions', () => {
  const request = fixture();

  assert.throws(
    () => validateAlignmentResult(
      request,
      result([unresolved(request, '')]),
    ),
    /Unresolved decisions require a reason/,
  );
});

test('LT-REG-154: rejects ambiguity with one candidate', () => {
  const request = fixture();

  assert.throws(
    () => validateAlignmentResult(
      request,
      result([
        ambiguous(request, [candidate()]),
      ]),
    ),
    /require multiple candidates/,
  );
});

test('LT-REG-155: rejects duplicate candidate ranges', () => {
  const request = fixture();

  assert.throws(
    () => validateAlignmentResult(
      request,
      result([
        ambiguous(request, [
          candidate(),
          candidate(4, 7, 'Other evidence'),
        ]),
      ]),
    ),
    /Duplicate candidate range/,
  );
});

test('LT-REG-156: refuses unresolved source projections', () => {
  const request = fixture(
    '<p>Before<span> </span>after.</p>',
    'Antes depois.',
  );

  assert.equal(
    request.projections[0].status,
    'unresolved',
  );

  assert.throws(
    () => validateAlignmentResult(
      request,
      result([matched(request)]),
    ),
    /Cannot align an unresolved source projection/,
  );

  validateAlignmentResult(
    request,
    result([unresolved(request)]),
  );
});

test('LT-REG-157: accepts zero-width anchor candidates', () => {
  const request = fixture(
    '<p>A<a id="page1"/>B</p>',
    'XY',
  );

  validateAlignmentResult(
    request,
    result([
      matched(request, candidate(1, 1)),
    ]),
  );
});

test('LT-REG-158: rejects incompatible range cardinality', () => {
  const textRequest = fixture();

  assert.throws(
    () => validateAlignmentResult(
      textRequest,
      result([
        matched(textRequest, candidate(4, 4)),
      ]),
    ),
    /Incompatible range cardinality/,
  );

  const anchorRequest = fixture(
    '<p>A<a id="page1"/>B</p>',
    'XY',
  );

  assert.throws(
    () => validateAlignmentResult(
      anchorRequest,
      result([
        matched(anchorRequest, candidate(0, 1)),
      ]),
    ),
    /Incompatible range cardinality/,
  );
});

test('LT-REG-159: validates Unicode code-point boundaries', () => {
  const request = fixture(
    '<p>A<b>B</b>C</p>',
    'A\u{1F600}C',
  );

  validateAlignmentResult(
    request,
    result([
      matched(request, candidate(1, 2)),
    ]),
  );

  assert.throws(
    () => validateAlignmentResult(
      request,
      result([
        matched(request, candidate(2, 4)),
      ]),
    ),
    /Invalid text range/,
  );
});

test('LT-REG-160: supports synchronous and asynchronous strategies', async () => {
  const request = fixture();

  const expected = result([matched(request)]);

  const synchronous = {
    id: 'fixture-strategy',
    align: () => expected,
  };

  const asynchronous = {
    id: 'fixture-strategy',
    align: async () => expected,
  };

  assert.deepEqual(
    await runAlignment(request, synchronous),
    expected,
  );

  assert.deepEqual(
    await runAlignment(request, asynchronous),
    expected,
  );
});

test('LT-REG-161: rejects strategy identity mismatches', async () => {
  const request = fixture();

  await assert.rejects(
    () => runAlignment(request, {
      id: 'expected-strategy',
      align: () => result([matched(request)]),
    }),
    /Alignment strategy ID mismatch/,
  );
});

test('LT-REG-162: does not dispatch empty translated text', async () => {
  const request = fixture(
    '<p>A<b>B</b>C</p>',
    ' ',
  );

  let called = false;

  await assert.rejects(
    () => runAlignment(request, {
      id: 'fixture-strategy',
      align: () => {
        called = true;
        return result([]);
      },
    }),
    /Translated text must not be empty/,
  );

  assert.equal(called, false);
});

test('LT-REG-163: validates without mutating the request or result', async () => {
  const request = fixture();

  const expected = result([matched(request)]);

  const before = JSON.stringify({
    request,
    expected,
  });

  await runAlignment(request, {
    id: 'fixture-strategy',
    align: () => expected,
  });

  assert.equal(
    JSON.stringify({ request, expected }),
    before,
  );
});


test('LT-REG-190: rejects invalid source projection coordinates', () => {
  const request = fixture();

  const invalid = {
    ...request,
    projections: [{
      ...request.projections[0],
      sourceRange: { start: 99, end: 100 },
    }],
  };

  assert.throws(
    () => validateAlignmentResult(
      invalid,
      result([matched(invalid)]),
    ),
    /Invalid text range/,
  );
});
