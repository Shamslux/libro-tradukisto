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
  planReconstructionEvents,
} from '../dist/reconstruction/reconstructionPlanner.js';

const processor = new EpubProcessor();

function fixture(
  body,
  translatedText,
  targetRanges,
) {
  const chapterId = 'reconstruction-planner-fixture';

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

  assert.equal(
    projections.length,
    targetRanges.length,
  );

  const decisions = projections.map(
    (projection, index) => {
      assert.equal(projection.status, 'resolved');

      return {
        annotationId: projection.annotation.id,
        status: 'matched',
        candidate: {
          targetRange: {
            start: targetRanges[index][0],
            end: targetRanges[index][1],
          },
          evidence: 'Explicit planner test alignment',
        },
      };
    },
  );

  return {
    originalXhtml,
    chapterId,
    alignmentRequest: {
      passage,
      translatedText,
      projections,
    },
    alignmentResult: {
      strategyId: 'reconstruction-planner-fixture',
      decisions,
    },
  };
}

function simpleFixture() {
  return fixture(
    '<p>Read <i>this</i> book.</p>',
    'Leia este livro.',
    [[5, 9]],
  );
}

function siblingFixture() {
  return fixture(
    '<p><b>Alpha</b> and <i>Bravo</i>.</p>',
    'Alfa e Bravo.',
    [[0, 4], [7, 12]],
  );
}

function annotationId(request, index) {
  return request
    .alignmentRequest
    .projections[index]
    .annotation.id;
}

function event(kind, annotationId, offset) {
  return {
    kind,
    annotationId,
    offset,
  };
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

test('LT-REG-288: plans no events for plain text', () => {
  const request = fixture(
    '<p>Plain text.</p>',
    'Texto simples.',
    [],
  );

  assert.deepEqual(
    planReconstructionEvents(request),
    [],
  );
});

test('LT-REG-289: plans a simple annotation boundary pair', () => {
  const request = simpleFixture();
  const id = annotationId(request, 0);

  assert.deepEqual(
    planReconstructionEvents(request),
    [
      event('open', id, 5),
      event('close', id, 9),
    ],
  );
});

test('LT-REG-290: closes adjacent siblings before opening the next', () => {
  const request = fixture(
    '<p><b>Alpha</b><i>Bravo</i></p>',
    'AlfaBravo',
    [[0, 4], [4, 9]],
  );

  const first = annotationId(request, 0);
  const second = annotationId(request, 1);

  assert.deepEqual(
    planReconstructionEvents(request),
    [
      event('open', first, 0),
      event('close', first, 4),
      event('open', second, 4),
      event('close', second, 9),
    ],
  );
});

test('LT-REG-291: preserves disjoint annotation intervals', () => {
  const request = siblingFixture();

  const first = annotationId(request, 0);
  const second = annotationId(request, 1);

  assert.deepEqual(
    planReconstructionEvents(request),
    [
      event('open', first, 0),
      event('close', first, 4),
      event('open', second, 7),
      event('close', second, 12),
    ],
  );
});

test('LT-REG-292: uses Unicode code-point offsets', () => {
  const request = fixture(
    '<p>Alpha <i>Bravo</i>.</p>',
    '\u{1F600} Bravo.',
    [[2, 7]],
  );

  const id = annotationId(request, 0);

  assert.deepEqual(
    planReconstructionEvents(request),
    [
      event('open', id, 2),
      event('close', id, 7),
    ],
  );
});

test('LT-REG-293: supports complete passage boundaries', () => {
  const request = fixture(
    '<p><strong>Alpha</strong></p>',
    'Alfa',
    [[0, 4]],
  );

  const id = annotationId(request, 0);

  assert.deepEqual(
    planReconstructionEvents(request),
    [
      event('open', id, 0),
      event('close', id, 4),
    ],
  );
});

test('LT-REG-294: is independent of projection ordering', () => {
  const request = siblingFixture();

  const reordered = {
    ...request,
    alignmentRequest: {
      ...request.alignmentRequest,
      projections: [
        ...request.alignmentRequest.projections,
      ].reverse(),
    },
  };

  assert.deepEqual(
    planReconstructionEvents(reordered),
    planReconstructionEvents(request),
  );
});

test('LT-REG-295: is independent of decision ordering', () => {
  const request = siblingFixture();

  const reordered = {
    ...request,
    alignmentResult: {
      ...request.alignmentResult,
      decisions: [
        ...request.alignmentResult.decisions,
      ].reverse(),
    },
  };

  assert.deepEqual(
    planReconstructionEvents(reordered),
    planReconstructionEvents(request),
  );
});

test('LT-REG-296: rejects unresolved alignment decisions', () => {
  const request = simpleFixture();

  const unresolved = {
    ...request,
    alignmentResult: {
      ...request.alignmentResult,
      decisions: [
        {
          annotationId: annotationId(request, 0),
          status: 'unresolved',
          reason: 'No reliable target alignment',
        },
      ],
    },
  };

  assert.throws(
    () => planReconstructionEvents(unresolved),
    /Reconstruction blocked/i,
  );
});

test('LT-REG-297: rejects omitted source annotations', () => {
  const request = simpleFixture();

  const incomplete = {
    ...request,
    alignmentRequest: {
      ...request.alignmentRequest,
      projections: [],
    },
    alignmentResult: {
      ...request.alignmentResult,
      decisions: [],
    },
  };

  assert.throws(
    () => planReconstructionEvents(incomplete),
    /Source annotation count mismatch/i,
  );
});

test('LT-REG-298: plans deterministically without input mutation', () => {
  const request = deepFreeze(siblingFixture());
  const before = JSON.stringify(request);

  const first = planReconstructionEvents(request);
  const second = planReconstructionEvents(request);

  assert.deepEqual(first, second);
  assert.equal(JSON.stringify(request), before);
});

test('LT-REG-299: rejects overlapping independent target intervals', () => {
  const request = fixture(
    '<p><b>Alpha</b> and <i>Bravo</i>.</p>',
    'Alfa e Bravo.',
    [[0, 8], [5, 12]],
  );

  assert.throws(
    () => planReconstructionEvents(request),
    /Reconstruction blocked/i,
  );
});


function nestedFixture() {
  return fixture(
    '<p><b>Alpha <i>Bravo</i> Charlie</b>.</p>',
    'Alfa Bravo Carlos.',
    [[0, 17], [5, 10]],
  );
}

test('LT-REG-300: plans a nested annotation pair', () => {
  const request = nestedFixture();

  const parent = annotationId(request, 0);
  const child = annotationId(request, 1);

  assert.deepEqual(
    planReconstructionEvents(request),
    [
      event('open', parent, 0),
      event('open', child, 5),
      event('close', child, 10),
      event('close', parent, 17),
    ],
  );
});

test('LT-REG-301: opens ancestors before descendants at equal offsets', () => {
  const request = fixture(
    '<p><b><i>Alpha</i> Bravo</b>.</p>',
    'Alfa Bravo.',
    [[0, 10], [0, 4]],
  );

  const parent = annotationId(request, 0);
  const child = annotationId(request, 1);

  assert.deepEqual(
    planReconstructionEvents(request),
    [
      event('open', parent, 0),
      event('open', child, 0),
      event('close', child, 4),
      event('close', parent, 10),
    ],
  );
});

test('LT-REG-302: closes descendants before ancestors at equal offsets', () => {
  const request = fixture(
    '<p><b>Alpha <i>Bravo</i></b>.</p>',
    'Alfa Bravo.',
    [[0, 10], [5, 10]],
  );

  const parent = annotationId(request, 0);
  const child = annotationId(request, 1);

  assert.deepEqual(
    planReconstructionEvents(request),
    [
      event('open', parent, 0),
      event('open', child, 5),
      event('close', child, 10),
      event('close', parent, 10),
    ],
  );
});

test('LT-REG-303: preserves ancestry across identical target intervals', () => {
  const request = fixture(
    '<p><b><i>Alpha</i></b></p>',
    'Alfa',
    [[0, 4], [0, 4]],
  );

  const parent = annotationId(request, 0);
  const child = annotationId(request, 1);

  assert.deepEqual(
    planReconstructionEvents(request),
    [
      event('open', parent, 0),
      event('open', child, 0),
      event('close', child, 4),
      event('close', parent, 4),
    ],
  );
});

test('LT-REG-304: preserves three levels of nested ancestry', () => {
  const request = fixture(
    '<p><b><i><em>Alpha</em></i></b></p>',
    'Alfa',
    [[0, 4], [0, 4], [0, 4]],
  );

  const outer = annotationId(request, 0);
  const middle = annotationId(request, 1);
  const inner = annotationId(request, 2);

  assert.deepEqual(
    planReconstructionEvents(request),
    [
      event('open', outer, 0),
      event('open', middle, 0),
      event('open', inner, 0),
      event('close', inner, 4),
      event('close', middle, 4),
      event('close', outer, 4),
    ],
  );
});

test('LT-REG-305: closes adjacent children before opening their siblings', () => {
  const request = fixture(
    '<p><b><i>Alpha</i><em>Bravo</em></b></p>',
    'AlfaBravo',
    [[0, 9], [0, 4], [4, 9]],
  );

  const parent = annotationId(request, 0);
  const first = annotationId(request, 1);
  const second = annotationId(request, 2);

  assert.deepEqual(
    planReconstructionEvents(request),
    [
      event('open', parent, 0),
      event('open', first, 0),
      event('close', first, 4),
      event('open', second, 4),
      event('close', second, 9),
      event('close', parent, 9),
    ],
  );
});

test('LT-REG-306: preserves independent hierarchical branches', () => {
  const request = fixture(
    '<p><b><i>Alpha</i></b> and ' +
      '<strong><em>Bravo</em></strong>.</p>',
    'Alfa e Bravo.',
    [[0, 4], [0, 4], [7, 12], [7, 12]],
  );

  const firstParent = annotationId(request, 0);
  const firstChild = annotationId(request, 1);
  const secondParent = annotationId(request, 2);
  const secondChild = annotationId(request, 3);

  assert.deepEqual(
    planReconstructionEvents(request),
    [
      event('open', firstParent, 0),
      event('open', firstChild, 0),
      event('close', firstChild, 4),
      event('close', firstParent, 4),
      event('open', secondParent, 7),
      event('open', secondChild, 7),
      event('close', secondChild, 12),
      event('close', secondParent, 12),
    ],
  );
});

test('LT-REG-307: nested planning is independent of projection order', () => {
  const request = nestedFixture();

  const reordered = {
    ...request,
    alignmentRequest: {
      ...request.alignmentRequest,
      projections: [
        ...request.alignmentRequest.projections,
      ].reverse(),
    },
  };

  assert.deepEqual(
    planReconstructionEvents(reordered),
    planReconstructionEvents(request),
  );
});

test('LT-REG-308: nested planning is independent of decision order', () => {
  const request = nestedFixture();

  const reordered = {
    ...request,
    alignmentResult: {
      ...request.alignmentResult,
      decisions: [
        ...request.alignmentResult.decisions,
      ].reverse(),
    },
  };

  assert.deepEqual(
    planReconstructionEvents(reordered),
    planReconstructionEvents(request),
  );
});

test('LT-REG-309: nested planning is deterministic and immutable', () => {
  const request = deepFreeze(nestedFixture());
  const before = JSON.stringify(request);

  const first = planReconstructionEvents(request);
  const second = planReconstructionEvents(request);

  assert.deepEqual(first, second);
  assert.equal(JSON.stringify(request), before);
});


function assertStructuralOrderBlocked(request) {
  assert.throws(
    () => planReconstructionEvents(request),
    /Reconstruction blocked:.*structural order/i,
  );
}

function openingAnnotationIds(request) {
  return planReconstructionEvents(request)
    .filter(item => item.kind === 'open')
    .map(item => item.annotationId);
}

test('LT-REG-325: blocks reversed independent siblings', () => {
  const request = fixture(
    '<p><b>Alpha</b> and <i>Bravo</i>.</p>',
    'Bravo e Alfa.',
    [[8, 12], [0, 5]],
  );

  assertStructuralOrderBlocked(request);
});

test('LT-REG-326: blocks reversed children of the same parent', () => {
  const request = fixture(
    '<p><strong><b>Alpha</b> and <i>Bravo</i></strong>.</p>',
    'Bravo e Alfa.',
    [[0, 12], [8, 12], [0, 5]],
  );

  assertStructuralOrderBlocked(request);
});

test('LT-REG-327: blocks reversed hierarchical branches', () => {
  const request = fixture(
    '<p><b><i>Alpha</i></b> and ' +
      '<strong><em>Bravo</em></strong>.</p>',
    'Bravo e Alfa.',
    [[8, 12], [8, 12], [0, 5], [0, 5]],
  );

  assertStructuralOrderBlocked(request);
});

test('LT-REG-328: blocks partial permutation of three siblings', () => {
  const request = fixture(
    '<p><b>Alpha</b>, <i>Bravo</i>, <em>Charlie</em>.</p>',
    'Alfa, Carlos, Bravo.',
    [[0, 4], [14, 19], [6, 12]],
  );

  assertStructuralOrderBlocked(request);
});

test('LT-REG-329: accepts preserved sibling order', () => {
  const request = siblingFixture();

  assert.deepEqual(
    openingAnnotationIds(request),
    [
      annotationId(request, 0),
      annotationId(request, 1),
    ],
  );
});

test('LT-REG-330: accepts displaced ranges with preserved order', () => {
  const request = fixture(
    '<p><b>Alpha</b> and <i>Bravo</i>.</p>',
    'Veja Alfa e Bravo.',
    [[5, 9], [12, 17]],
  );

  assert.deepEqual(
    planReconstructionEvents(request),
    [
      event('open', annotationId(request, 0), 5),
      event('close', annotationId(request, 0), 9),
      event('open', annotationId(request, 1), 12),
      event('close', annotationId(request, 1), 17),
    ],
  );
});

test('LT-REG-331: structural order does not depend on projection order', () => {
  const request = siblingFixture();

  const reordered = {
    ...request,
    alignmentRequest: {
      ...request.alignmentRequest,
      projections: [
        ...request.alignmentRequest.projections,
      ].reverse(),
    },
  };

  assert.deepEqual(
    openingAnnotationIds(reordered),
    [
      annotationId(request, 0),
      annotationId(request, 1),
    ],
  );
});

test('LT-REG-332: structural order does not depend on decision order', () => {
  const request = siblingFixture();

  const reordered = {
    ...request,
    alignmentResult: {
      ...request.alignmentResult,
      decisions: [
        ...request.alignmentResult.decisions,
      ].reverse(),
    },
  };

  assert.deepEqual(
    openingAnnotationIds(reordered),
    [
      annotationId(request, 0),
      annotationId(request, 1),
    ],
  );
});

test('LT-REG-333: preserves ancestor order for identical intervals', () => {
  const request = fixture(
    '<p><b><i><em>Alpha</em></i></b></p>',
    'Alfa',
    [[0, 4], [0, 4], [0, 4]],
  );

  assert.deepEqual(
    openingAnnotationIds(request),
    [
      annotationId(request, 0),
      annotationId(request, 1),
      annotationId(request, 2),
    ],
  );
});

test('LT-REG-334: accepts a passage without structural annotations', () => {
  const request = fixture(
    '<p>Plain text.</p>',
    'Texto simples.',
    [],
  );

  assert.deepEqual(
    openingAnnotationIds(request),
    [],
  );
});
