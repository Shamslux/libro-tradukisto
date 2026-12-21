import test from 'node:test';
import assert from 'node:assert/strict';

import { EpubProcessor } from '../dist/index.js';

import {
  buildPassageCoordinates,
} from '../dist/alignment/textCoordinates.js';

import {
  projectAnnotations,
} from '../dist/alignment/annotationProjection.js';

import {
  validateSourcePassageIntegrity,
} from '../dist/reconstruction/sourceIntegrity.js';

const processor = new EpubProcessor();

function fixture(
  body = '<p>Read <i>this</i> book.</p><p>Another passage.</p>',
) {
  const chapterId = 'source-integrity-fixture';

  const originalXhtml =
    '<html xmlns="http://www.w3.org/1999/xhtml">' +
    `<body>${body}</body></html>`;

  const allSegments = processor
    .splitIntoBlocks(originalXhtml, chapterId)
    .flatMap(block => block.segments);

  assert.ok(allSegments.length > 0);

  const passageId = allSegments[0].passageId;

  const segments = allSegments.filter(
    segment => segment.passageId === passageId,
  );

  const passage = buildPassageCoordinates(segments);

  const annotations = processor
    .extractInlineAnnotations(originalXhtml, chapterId)
    .filter(annotation => annotation.passageId === passageId);

  const projections = projectAnnotations(
    passage,
    annotations,
  );

  const decisions = projections.map(projection => {
    assert.equal(projection.status, 'resolved');

    return {
      annotationId: projection.annotation.id,
      status: 'matched',
      candidate: {
        targetRange: {
          ...projection.sourceRange,
        },
        evidence: 'Identity fixture',
      },
    };
  });

  return {
    originalXhtml,
    chapterId,
    alignmentRequest: {
      passage,
      translatedText: passage.text,
      projections,
    },
    alignmentResult: {
      strategyId: 'source-integrity-fixture',
      decisions,
    },
  };
}

function withPassage(request, changes) {
  return {
    ...request,
    alignmentRequest: {
      ...request.alignmentRequest,
      passage: {
        ...request.alignmentRequest.passage,
        ...changes,
      },
    },
  };
}

function withSegments(request, transform) {
  return withPassage(request, {
    segments: transform(
      request.alignmentRequest.passage.segments,
    ),
  });
}

function deepFreeze(value) {
  if (
    value !== null &&
    typeof value === 'object' &&
    !Object.isFrozen(value)
  ) {
    for (const child of Object.values(value)) {
      deepFreeze(child);
    }

    Object.freeze(value);
  }

  return value;
}

test('LT-REG-256: accepts freshly extracted source passage', () => {
  assert.doesNotThrow(() => {
    validateSourcePassageIntegrity(fixture());
  });
});

test('LT-REG-257: rejects unknown source passage ID', () => {
  const request = withPassage(fixture(), {
    passageId: 'nonexistent-passage',
  });

  assert.throws(
    () => validateSourcePassageIntegrity(request),
    /Source passage not found/i,
  );
});

test('LT-REG-258: rejects incompatible chapter identity', () => {
  const request = {
    ...fixture(),
    chapterId: 'different-chapter',
  };

  assert.throws(
    () => validateSourcePassageIntegrity(request),
    /Source segment ID mismatch|Source passage not found/i,
  );
});

test('LT-REG-259: rejects altered source passage text', () => {
  const request = withPassage(fixture(), {
    text: 'Read that book.',
  });

  assert.throws(
    () => validateSourcePassageIntegrity(request),
    /Source passage text mismatch/i,
  );
});

test('LT-REG-260: rejects omitted source segment', () => {
  const request = withSegments(
    fixture(),
    segments => segments.slice(0, -1),
  );

  assert.throws(
    () => validateSourcePassageIntegrity(request),
    /Source segment count mismatch/i,
  );
});

test('LT-REG-261: rejects additional source segment', () => {
  const request = withSegments(
    fixture(),
    segments => [
      ...segments,
      {
        ...segments[0],
        segmentId: 'unexpected-segment',
      },
    ],
  );

  assert.throws(
    () => validateSourcePassageIntegrity(request),
    /Source segment count mismatch/i,
  );
});

test('LT-REG-262: rejects reordered source segments', () => {
  const request = withSegments(
    fixture(),
    segments => [...segments].reverse(),
  );

  assert.throws(
    () => validateSourcePassageIntegrity(request),
    /Source segment ID mismatch/i,
  );
});

test('LT-REG-263: rejects altered source segment ID', () => {
  const request = withSegments(
    fixture(),
    segments => segments.map((segment, index) =>
      index === 0
        ? {
            ...segment,
            segmentId: 'altered-segment',
          }
        : segment,
    ),
  );

  assert.throws(
    () => validateSourcePassageIntegrity(request),
    /Source segment ID mismatch/i,
  );
});

test('LT-REG-264: rejects altered source text coordinates', () => {
  const request = withSegments(
    fixture(),
    segments => segments.map((segment, index) =>
      index === 0
        ? {
            ...segment,
            textRange: {
              ...segment.textRange,
              end: segment.textRange.end - 1,
            },
          }
        : segment,
    ),
  );

  assert.throws(
    () => validateSourcePassageIntegrity(request),
    /Source text range mismatch/i,
  );
});

test('LT-REG-265: rejects altered separator coordinates', () => {
  const request = withSegments(
    fixture(),
    segments => segments.map((segment, index) =>
      index === 0
        ? {
            ...segment,
            separatorRange: {
              ...segment.separatorRange,
              end: segment.separatorRange.end + 1,
            },
          }
        : segment,
    ),
  );

  assert.throws(
    () => validateSourcePassageIntegrity(request),
    /Source separator range mismatch/i,
  );
});

test('LT-REG-266: accepts supplementary Unicode source text', () => {
  const request = fixture(
    '<p>Alpha &#x1F600; <i>Bravo</i>.</p>',
  );

  assert.ok(
    request.alignmentRequest.passage.text.includes(
      '\u{1F600}',
    ),
  );

  assert.doesNotThrow(() => {
    validateSourcePassageIntegrity(request);
  });
});

test('LT-REG-267: preserves immutable source integrity input', () => {
  const request = deepFreeze(fixture());
  const before = JSON.stringify(request);

  validateSourcePassageIntegrity(request);
  validateSourcePassageIntegrity(request);

  assert.equal(JSON.stringify(request), before);
});
