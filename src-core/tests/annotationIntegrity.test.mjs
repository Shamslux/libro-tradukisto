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
  validateSourceAnnotationIntegrity,
} from '../dist/reconstruction/annotationIntegrity.js';

const processor = new EpubProcessor();

function fixture(
  body = '<p>Read <b class="outer">this <i>good</i> book</b>.</p>' +
    '<p>Another <em>passage</em>.</p>',
) {
  const chapterId = 'annotation-integrity-fixture';

  const originalXhtml =
    '<html xmlns="http://www.w3.org/1999/xhtml">' +
    `<body>${body}</body></html>`;

  const segments = processor
    .splitIntoBlocks(originalXhtml, chapterId)
    .flatMap(block => block.segments);

  assert.ok(segments.length > 0);

  const passageId = segments[0].passageId;

  const passage = buildPassageCoordinates(
    segments.filter(
      segment => segment.passageId === passageId,
    ),
  );

  const annotations = processor
    .extractInlineAnnotations(originalXhtml, chapterId)
    .filter(
      annotation => annotation.passageId === passageId,
    );

  const projections = projectAnnotations(
    passage,
    annotations,
  );

  return withProjections({
    originalXhtml,
    chapterId,
    alignmentRequest: {
      passage,
      translatedText: passage.text,
      projections: [],
    },
    alignmentResult: {
      strategyId: 'annotation-integrity-fixture',
      decisions: [],
    },
  }, projections);
}

function withProjections(request, projections) {
  const decisions = projections.map(projection => ({
    annotationId: projection.annotation.id,
    status: 'unresolved',
    reason: 'Source integrity fixture',
  }));

  return {
    ...request,
    alignmentRequest: {
      ...request.alignmentRequest,
      projections,
    },
    alignmentResult: {
      ...request.alignmentResult,
      decisions,
    },
  };
}

function changeProjection(request, index, transform) {
  return withProjections(
    request,
    request.alignmentRequest.projections.map(
      (projection, currentIndex) =>
        currentIndex === index
          ? transform(projection)
          : projection,
    ),
  );
}

function changeAnnotation(request, index, changes) {
  return changeProjection(
    request,
    index,
    projection => ({
      ...projection,
      annotation: {
        ...projection.annotation,
        ...changes,
      },
    }),
  );
}

function assertRejected(request, pattern) {
  assert.throws(
    () => validateSourceAnnotationIntegrity(request),
    pattern,
  );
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

test('LT-REG-268: accepts authentic source annotations', () => {
  const request = fixture();

  assert.equal(
    request.alignmentRequest.projections.length,
    2,
  );

  assert.doesNotThrow(() => {
    validateSourceAnnotationIntegrity(request);
  });
});

test('LT-REG-269: accepts a passage without annotations', () => {
  const request = fixture(
    '<p>Plain text.</p><p>Other <i>text</i>.</p>',
  );

  assert.equal(
    request.alignmentRequest.projections.length,
    0,
  );

  assert.doesNotThrow(() => {
    validateSourceAnnotationIntegrity(request);
  });
});

test('LT-REG-270: rejects omitted source annotation', () => {
  const request = fixture();

  assertRejected(
    withProjections(
      request,
      request.alignmentRequest.projections.slice(0, -1),
    ),
    /Source annotation count mismatch/i,
  );
});

test('LT-REG-271: rejects additional source annotation', () => {
  const request = fixture();
  const projections = request.alignmentRequest.projections;

  assertRejected(
    withProjections(request, [
      ...projections,
      {
        ...projections[0],
        annotation: {
          ...projections[0].annotation,
          id: 'fabricated-annotation',
        },
      },
    ]),
    /Source annotation count mismatch/i,
  );
});

test('LT-REG-272: rejects duplicate source annotation', () => {
  const request = fixture();
  const projections = request.alignmentRequest.projections;

  assertRejected(
    withProjections(request, [
      projections[0],
      projections[0],
    ]),
    /Duplicate (?:annotation|projection ID)/i,
  );
});

test('LT-REG-273: rejects altered annotation DOM path', () => {
  assertRejected(
    changeAnnotation(fixture(), 0, {
      elementPath: '/fabricated/path',
    }),
    /Source annotation metadata mismatch/i,
  );
});

test('LT-REG-274: rejects altered annotation tag', () => {
  assertRejected(
    changeAnnotation(fixture(), 0, {
      tagName: 'script',
    }),
    /Source annotation metadata mismatch/i,
  );
});

test('LT-REG-275: rejects altered annotation attributes', () => {
  const request = fixture();
  const annotation =
    request.alignmentRequest.projections[0].annotation;

  assertRejected(
    changeAnnotation(request, 0, {
      attributes: {
        ...annotation.attributes,
        class: 'fabricated-class',
      },
    }),
    /Source annotation metadata mismatch/i,
  );
});

test('LT-REG-276: rejects altered annotation classification', () => {
  const request = fixture();
  const annotation =
    request.alignmentRequest.projections[0].annotation;

  assertRejected(
    changeAnnotation(request, 0, {
      classification: {
        ...annotation.classification,
        role: 'unknown',
      },
    }),
    /Source annotation metadata mismatch/i,
  );
});

test('LT-REG-277: rejects altered annotation namespace', () => {
  assertRejected(
    changeAnnotation(fixture(), 0, {
      namespaceUri: 'urn:fabricated:namespace',
    }),
    /Source annotation metadata mismatch/i,
  );
});

test('LT-REG-278: rejects altered annotation source text', () => {
  assertRejected(
    changeAnnotation(fixture(), 0, {
      sourceText: 'Fabricated text',
    }),
    /Source annotation metadata mismatch/i,
  );
});

test('LT-REG-279: rejects altered annotation segment association', () => {
  assertRejected(
    changeAnnotation(fixture(), 0, {
      segmentIds: ['fabricated-segment'],
    }),
    /Source annotation metadata mismatch/i,
  );
});

test('LT-REG-280: rejects altered annotation hierarchy', () => {
  const request = fixture();

  const index =
    request.alignmentRequest.projections.findIndex(
      projection =>
        projection.annotation.parentAnnotationId !== undefined,
    );

  assert.ok(index >= 0);

  assertRejected(
    changeAnnotation(request, index, {
      parentAnnotationId: undefined,
    }),
    /Source annotation metadata mismatch/i,
  );
});

test('LT-REG-281: rejects altered annotation source range', () => {
  const request = fixture();

  assertRejected(
    changeProjection(request, 0, projection => {
      assert.equal(projection.status, 'resolved');

      return {
        ...projection,
        sourceRange: {
          ...projection.sourceRange,
          end: projection.sourceRange.end - 1,
        },
      };
    }),
    /Source annotation range mismatch/i,
  );
});

test('LT-REG-282: rejects altered annotation projection status', () => {
  const request = fixture();

  assertRejected(
    changeProjection(request, 0, projection => {
      assert.equal(projection.status, 'resolved');

      return {
        annotation: projection.annotation,
        status: 'unresolved',
        reason: 'missing-boundary',
      };
    }),
    /Source annotation projection status mismatch/i,
  );
});

test('LT-REG-283: preserves immutable annotation input', () => {
  const request = deepFreeze(fixture());
  const before = JSON.stringify(request);

  validateSourceAnnotationIntegrity(request);
  validateSourceAnnotationIntegrity(request);

  assert.equal(JSON.stringify(request), before);
});

test('LT-REG-284: rejects fabricated annotation identity', () => {
  assertRejected(
    changeAnnotation(fixture(), 0, {
      id: 'fabricated-annotation-id',
    }),
    /Source annotation not found/i,
  );
});

test('LT-REG-285: rejects altered annotation passage association', () => {
  assertRejected(
    changeAnnotation(fixture(), 0, {
      passageId: 'foreign-passage',
    }),
    /Source annotation metadata mismatch/i,
  );
});

test('LT-REG-286: rejects altered annotation neighbor identity', () => {
  for (const field of [
    'previousSegmentId',
    'nextSegmentId',
  ]) {
    assertRejected(
      changeAnnotation(fixture(), 0, {
        [field]: 'fabricated-neighbor',
      }),
      /Source annotation metadata mismatch/i,
    );
  }
});

test('LT-REG-287: accepts reordered authentic projections', () => {
  const request = fixture();

  const reordered = withProjections(
    request,
    [...request.alignmentRequest.projections].reverse(),
  );

  assert.doesNotThrow(() => {
    validateSourceAnnotationIntegrity(reordered);
  });
});
