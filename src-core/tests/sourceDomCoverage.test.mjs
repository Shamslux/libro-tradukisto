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
  validateSourceDomCoverage,
} from '../dist/reconstruction/sourceDomCoverage.js';

const processor = new EpubProcessor();

function fixture(body, passageIndex = 0) {
  const chapterId = 'source-dom-coverage-fixture';

  const originalXhtml =
    '<html xmlns="http://www.w3.org/1999/xhtml">' +
    `<body>${body}</body></html>`;

  const segments = processor
    .splitIntoBlocks(originalXhtml, chapterId)
    .flatMap(block => block.segments);

  const passageIds = [
    ...new Set(
      segments.map(segment => segment.passageId),
    ),
  ];

  assert.ok(passageIds.length > passageIndex);

  const passageId = passageIds[passageIndex];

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

  // Isolate source DOM coverage from alignment eligibility.
  // Unresolved target decisions are intentional here.
  const decisions = projections.map(projection => ({
    annotationId: projection.annotation.id,
    status: 'unresolved',
    reason: 'Source DOM coverage fixture',
  }));

  return {
    originalXhtml,
    chapterId,
    alignmentRequest: {
      passage,
      translatedText: passage.text,
      projections,
    },
    alignmentResult: {
      strategyId: 'source-dom-coverage-fixture',
      decisions,
    },
  };
}

function assertAccepted(body, passageIndex = 0) {
  const request = fixture(body, passageIndex);

  assert.doesNotThrow(
    () => validateSourceDomCoverage(request),
  );
}

function assertBlocked(body, passageIndex = 0) {
  const request = fixture(body, passageIndex);

  assert.throws(
    () => validateSourceDomCoverage(request),
    /Source DOM coverage blocked/i,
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

test('LT-REG-310: accepts a plain text passage', () => {
  assertAccepted(
    '<p>Plain text.</p>',
  );
});

test('LT-REG-311: accepts supported inline formatting', () => {
  assertAccepted(
    '<p>Read <b>this</b> and <i>that</i>.</p>',
  );
});

test('LT-REG-312: accepts supported nested formatting', () => {
  assertAccepted(
    '<p>Read <strong>this <em>good</em> book</strong>.</p>',
  );
});

test('LT-REG-313: blocks excluded inline code', () => {
  assertBlocked(
    '<p>Before <code>example()</code> after.</p>',
  );
});

test('LT-REG-314: blocks embedded SVG content', () => {
  assertBlocked(
    '<p>Before ' +
      '<svg xmlns="http://www.w3.org/2000/svg">' +
      '<text>Diagram</text></svg> after.</p>',
  );
});

test('LT-REG-315: blocks embedded MathML content', () => {
  assertBlocked(
    '<p>Before ' +
      '<math xmlns="http://www.w3.org/1998/Math/MathML">' +
      '<mi>x</mi></math> after.</p>',
  );
});

test('LT-REG-316: blocks inline image resources', () => {
  assertBlocked(
    '<p>Before <img src="figure.png" alt="Figure"/> after.</p>',
  );
});

test('LT-REG-317: blocks unsupported line break elements', () => {
  assertBlocked(
    '<p>First line<br/>Second line.</p>',
  );
});

test('LT-REG-318: blocks unrepresented XML comments', () => {
  assertBlocked(
    '<p>Before <!-- preserve this comment --> after.</p>',
  );
});

test('LT-REG-319: blocks empty anchors requiring preservation', () => {
  assertBlocked(
    '<p><a id="page_42"></a>Page text.</p>',
  );
});

test('LT-REG-320: blocks links requiring specialized handling', () => {
  assertBlocked(
    '<p>Read <a href="chapter2.xhtml">more</a>.</p>',
  );
});

test('LT-REG-321: ignores excluded content in another passage', () => {
  assertAccepted(
    '<p>Selected passage.</p>' +
      '<p>Other <code>example()</code> passage.</p>',
  );
});

test('LT-REG-322: blocks unsupported inline elements', () => {
  assertBlocked(
    '<p>Read <span class="unknown">this</span> book.</p>',
  );
});

test('LT-REG-323: blocks empty formatting elements', () => {
  assertBlocked(
    '<p>Before <b></b> after.</p>',
  );
});

test('LT-REG-324: validates deterministically without mutation', () => {
  const request = deepFreeze(
    fixture(
      '<p>Read <b>this <i>good</i> book</b>.</p>',
    ),
  );

  const before = JSON.stringify(request);

  assert.doesNotThrow(
    () => validateSourceDomCoverage(request),
  );

  assert.doesNotThrow(
    () => validateSourceDomCoverage(request),
  );

  assert.equal(
    JSON.stringify(request),
    before,
  );
});
