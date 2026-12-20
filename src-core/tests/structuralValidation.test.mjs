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
  validateStructuralAlignment,
} from '../dist/alignment/structuralValidation.js';

const processor = new EpubProcessor();

function fixture(
  body = '<p>Read <i>this</i> book.</p>',
  translatedText = 'Read this book.',
) {
  const source =
    '<html xmlns="http://www.w3.org/1999/xhtml">' +
    `<body>${body}</body></html>`;

  const chapterId = 'structural-validation-fixture';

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

function candidate(start, end) {
  return {
    targetRange: { start, end },
    evidence: 'Fixture correspondence',
  };
}

function matched(request, start = 5, end = 9) {
  return {
    annotationId: request.projections[0].annotation.id,
    status: 'matched',
    candidate: candidate(start, end),
  };
}

function result(decisions) {
  return {
    strategyId: 'fixture-strategy',
    decisions,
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

test('LT-REG-191: accepts passages without annotations', () => {
  const request = fixture(
    '<p>Read this book.</p>',
    'Leia este livro.',
  );

  assert.equal(request.projections.length, 0);

  assert.deepEqual(
    validateStructuralAlignment(request, result([])),
    {
      status: 'compatible',
      issues: [],
    },
  );
});

test('LT-REG-192: accepts a simple compatible alignment', () => {
  const request = fixture();

  assert.deepEqual(
    validateStructuralAlignment(
      request,
      result([matched(request)]),
    ),
    {
      status: 'compatible',
      issues: [],
    },
  );
});

test('LT-REG-193: blocks unresolved alignment decisions', () => {
  const request = fixture();
  const id = request.projections[0].annotation.id;

  const report = validateStructuralAlignment(
    request,
    result([{
      annotationId: id,
      status: 'unresolved',
      reason: 'Insufficient evidence',
    }]),
  );

  assert.equal(report.status, 'blocked');
  assert.equal(report.issues.length, 1);
  assert.equal(
    report.issues[0].code,
    'unresolved-alignment',
  );
  assert.deepEqual(
    report.issues[0].annotationIds,
    [id],
  );
  assert.ok(report.issues[0].message.trim());
});

test('LT-REG-194: blocks ambiguous alignment decisions', () => {
  const request = fixture(
    '<p>Read <i>this</i> book.</p>',
    'Read this and this.',
  );

  const id = request.projections[0].annotation.id;

  const report = validateStructuralAlignment(
    request,
    result([{
      annotationId: id,
      status: 'ambiguous',
      candidates: [
        candidate(5, 9),
        candidate(14, 18),
      ],
    }]),
  );

  assert.equal(report.status, 'blocked');
  assert.equal(report.issues.length, 1);
  assert.equal(
    report.issues[0].code,
    'ambiguous-alignment',
  );
  assert.deepEqual(
    report.issues[0].annotationIds,
    [id],
  );
  assert.ok(report.issues[0].message.trim());
});

test('LT-REG-195: rejects invalid alignment protocol', () => {
  const request = fixture();

  assert.throws(
    () => validateStructuralAlignment(
      request,
      result([]),
    ),
    /Incorrect alignment decision count/,
  );
});

test('LT-REG-196: validates without mutating inputs', () => {
  const request = deepFreeze(fixture());

  const alignment = deepFreeze(
    result([matched(request)]),
  );

  const before = JSON.stringify({
    request,
    alignment,
  });

  const first = validateStructuralAlignment(
    request,
    alignment,
  );

  const second = validateStructuralAlignment(
    request,
    alignment,
  );

  assert.equal(first.status, 'compatible');
  assert.deepEqual(first, second);

  assert.equal(
    JSON.stringify({ request, alignment }),
    before,
  );
});

test('LT-REG-197: rejects malformed Unicode', () => {
  const request = fixture(
    '<p>Read this book.</p>',
    '\uD800',
  );

  assert.throws(
    () => validateStructuralAlignment(
      request,
      result([]),
    ),
    /Unicode|surrogate/i,
  );
});

test('LT-REG-198: blocks target ranges splitting graphemes', () => {
  const request = fixture(
    '<p><i>x</i></p>',
    'e\u0301',
  );

  const id = request.projections[0].annotation.id;

  const report = validateStructuralAlignment(
    request,
    result([matched(request, 0, 1)]),
  );

  assert.equal(report.status, 'blocked');
  assert.equal(report.issues.length, 1);
  assert.equal(
    report.issues[0].code,
    'unsafe-grapheme-boundary',
  );
  assert.deepEqual(
    report.issues[0].annotationIds,
    [id],
  );
});

function hierarchyFixture() {
  const request = fixture(
    '<p><b>Read <i>this</i> book</b>.</p>',
    'Read this book.',
  );

  assert.equal(request.projections.length, 2);

  const parent = request.projections.find(
    projection => projection.annotation.tagName === 'b',
  );

  const child = request.projections.find(
    projection => projection.annotation.tagName === 'i',
  );

  assert.ok(parent);
  assert.ok(child);

  assert.equal(parent.status, 'resolved');
  assert.equal(child.status, 'resolved');

  assert.equal(
    child.annotation.parentAnnotationId,
    parent.annotation.id,
  );

  return { request, parent, child };
}

function matchProjection(
  projection,
  start = projection.sourceRange.start,
  end = projection.sourceRange.end,
) {
  return {
    annotationId: projection.annotation.id,
    status: 'matched',
    candidate: candidate(start, end),
  };
}

function identityAlignment(request) {
  return result(
    request.projections.map(
      projection => {
        assert.equal(projection.status, 'resolved');
        return matchProjection(projection);
      },
    ),
  );
}

function replaceProjection(request, id, transform) {
  return {
    ...request,
    projections: request.projections.map(
      projection =>
        projection.annotation.id === id
          ? transform(projection)
          : projection,
    ),
  };
}

function withParent(projection, parentAnnotationId) {
  return {
    ...projection,
    annotation: {
      ...projection.annotation,
      parentAnnotationId,
    },
  };
}

function assertStructuralIssue(report, code, ids) {
  assert.equal(report.status, 'blocked');

  const issue = report.issues.find(
    item =>
      item.code === code &&
      ids.every(id => item.annotationIds.includes(id)),
  );

  assert.ok(issue, `Expected structural issue: ${code}`);
  assert.ok(issue.message.trim());
}

test('LT-REG-199: accepts nested target ranges', () => {
  const { request } = hierarchyFixture();

  assert.deepEqual(
    validateStructuralAlignment(
      request,
      identityAlignment(request),
    ),
    {
      status: 'compatible',
      issues: [],
    },
  );
});

test('LT-REG-200: blocks a child outside its parent', () => {
  const { request, parent, child } = hierarchyFixture();

  const report = validateStructuralAlignment(
    request,
    result([
      matchProjection(parent, 0, 4),
      matchProjection(child, 5, 9),
    ]),
  );

  assertStructuralIssue(
    report,
    'target-hierarchy-violation',
    [parent.annotation.id, child.annotation.id],
  );
});

test('LT-REG-201: accepts equal ranges for nested annotations', () => {
  const request = fixture(
    '<p><b><i>this</i></b></p>',
    'this',
  );

  assert.equal(request.projections.length, 2);

  assert.deepEqual(
    validateStructuralAlignment(
      request,
      identityAlignment(request),
    ),
    {
      status: 'compatible',
      issues: [],
    },
  );
});

test('LT-REG-202: accepts three levels of ancestry', () => {
  const request = fixture(
    '<p><b>Read <i>this <em>book</em></i></b>.</p>',
    'Read this book.',
  );

  assert.equal(request.projections.length, 3);

  assert.deepEqual(
    validateStructuralAlignment(
      request,
      identityAlignment(request),
    ),
    {
      status: 'compatible',
      issues: [],
    },
  );
});

test('LT-REG-203: blocks missing parent annotations', () => {
  const { request, child } = hierarchyFixture();

  const invalid = replaceProjection(
    request,
    child.annotation.id,
    projection => withParent(
      projection,
      'missing-parent-id',
    ),
  );

  const report = validateStructuralAlignment(
    invalid,
    identityAlignment(invalid),
  );

  assertStructuralIssue(
    report,
    'missing-parent-annotation',
    [child.annotation.id],
  );
});

test('LT-REG-204: blocks self-referential ancestry', () => {
  const { request, child } = hierarchyFixture();

  const invalid = replaceProjection(
    request,
    child.annotation.id,
    projection => withParent(
      projection,
      child.annotation.id,
    ),
  );

  const report = validateStructuralAlignment(
    invalid,
    identityAlignment(invalid),
  );

  assertStructuralIssue(
    report,
    'cyclic-annotation-hierarchy',
    [child.annotation.id],
  );
});

test('LT-REG-205: blocks cyclic annotation ancestry', () => {
  const { request, parent, child } = hierarchyFixture();

  const invalid = replaceProjection(
    request,
    parent.annotation.id,
    projection => withParent(
      projection,
      child.annotation.id,
    ),
  );

  const report = validateStructuralAlignment(
    invalid,
    identityAlignment(invalid),
  );

  assertStructuralIssue(
    report,
    'cyclic-annotation-hierarchy',
    [parent.annotation.id, child.annotation.id],
  );
});

test('LT-REG-206: blocks partially escaped child ranges', () => {
  const { request, parent, child } = hierarchyFixture();

  const report = validateStructuralAlignment(
    request,
    result([
      matchProjection(parent, 0, 7),
      matchProjection(child, 5, 9),
    ]),
  );

  assertStructuralIssue(
    report,
    'target-hierarchy-violation',
    [parent.annotation.id, child.annotation.id],
  );
});

test('LT-REG-207: blocks invalid source hierarchy', () => {
  const { request, parent, child } = hierarchyFixture();

  const invalid = replaceProjection(
    request,
    parent.annotation.id,
    projection => ({
      ...projection,
      sourceRange: { start: 0, end: 4 },
    }),
  );

  const report = validateStructuralAlignment(
    invalid,
    identityAlignment(request),
  );

  assertStructuralIssue(
    report,
    'source-hierarchy-violation',
    [parent.annotation.id, child.annotation.id],
  );
});

test('LT-REG-208: accepts reordered alignment decisions', () => {
  const { request } = hierarchyFixture();

  const alignment = identityAlignment(request);

  const reordered = {
    ...alignment,
    decisions: [...alignment.decisions].reverse(),
  };

  assert.deepEqual(
    validateStructuralAlignment(request, reordered),
    {
      status: 'compatible',
      issues: [],
    },
  );
});

function siblingFixture() {
  const request = fixture(
    '<p><b><i>Alpha</i> and <em>Bravo</em></b>.</p>',
    'Alpha and Bravo.',
  );

  const parent = request.projections.find(
    projection => projection.annotation.tagName === 'b',
  );

  const left = request.projections.find(
    projection => projection.annotation.tagName === 'i',
  );

  const right = request.projections.find(
    projection => projection.annotation.tagName === 'em',
  );

  assert.equal(request.projections.length, 3);

  for (const projection of [parent, left, right]) {
    assert.ok(projection);
    assert.equal(projection.status, 'resolved');
  }

  assert.equal(
    left.annotation.parentAnnotationId,
    parent.annotation.id,
  );

  assert.equal(
    right.annotation.parentAnnotationId,
    parent.annotation.id,
  );

  return { request, parent, left, right };
}

function siblingAlignment(
  parent,
  left,
  right,
  leftRange,
  rightRange,
) {
  return result([
    matchProjection(parent),
    matchProjection(left, ...leftRange),
    matchProjection(right, ...rightRange),
  ]);
}

test('LT-REG-209: accepts disjoint sibling ranges', () => {
  const { request } = siblingFixture();

  assert.deepEqual(
    validateStructuralAlignment(
      request,
      identityAlignment(request),
    ),
    {
      status: 'compatible',
      issues: [],
    },
  );
});

test('LT-REG-210: accepts adjacent sibling ranges', () => {
  const { request, parent, left, right } =
    siblingFixture();

  assert.deepEqual(
    validateStructuralAlignment(
      request,
      siblingAlignment(
        parent,
        left,
        right,
        [0, 5],
        [5, 10],
      ),
    ),
    {
      status: 'compatible',
      issues: [],
    },
  );
});

test('LT-REG-211: blocks crossing sibling ranges', () => {
  const { request, parent, left, right } =
    siblingFixture();

  const report = validateStructuralAlignment(
    request,
    siblingAlignment(
      parent,
      left,
      right,
      [0, 8],
      [5, 12],
    ),
  );

  assertStructuralIssue(
    report,
    'target-independent-overlap',
    [left.annotation.id, right.annotation.id],
  );
});

test('LT-REG-212: blocks containment between siblings', () => {
  const { request, parent, left, right } =
    siblingFixture();

  const report = validateStructuralAlignment(
    request,
    siblingAlignment(
      parent,
      left,
      right,
      [0, 12],
      [3, 8],
    ),
  );

  assertStructuralIssue(
    report,
    'target-independent-overlap',
    [left.annotation.id, right.annotation.id],
  );
});

test('LT-REG-213: blocks equal independent ranges', () => {
  const { request, parent, left, right } =
    siblingFixture();

  const report = validateStructuralAlignment(
    request,
    siblingAlignment(
      parent,
      left,
      right,
      [3, 8],
      [3, 8],
    ),
  );

  assertStructuralIssue(
    report,
    'target-independent-overlap',
    [left.annotation.id, right.annotation.id],
  );
});

test('LT-REG-214: accepts reordered independent ranges', () => {
  const { request, parent, left, right } =
    siblingFixture();

  const reordered = {
    ...request,
    translatedText: 'Bravo and Alpha.',
  };

  assert.deepEqual(
    validateStructuralAlignment(
      reordered,
      siblingAlignment(
        parent,
        left,
        right,
        [10, 15],
        [0, 5],
      ),
    ),
    {
      status: 'compatible',
      issues: [],
    },
  );
});

test('LT-REG-215: blocks independent source overlap', () => {
  const { request, left, right } =
    siblingFixture();

  const invalid = replaceProjection(
    request,
    right.annotation.id,
    projection => ({
      ...projection,
      sourceRange: { start: 3, end: 12 },
    }),
  );

  const report = validateStructuralAlignment(
    invalid,
    identityAlignment(request),
  );

  assertStructuralIssue(
    report,
    'source-independent-overlap',
    [left.annotation.id, right.annotation.id],
  );
});

test('LT-REG-216: accepts indirect ancestor containment', () => {
  const request = fixture(
    '<p><b><i><em>Alpha</em></i></b>.</p>',
    'Alpha.',
  );

  assert.equal(request.projections.length, 3);

  assert.deepEqual(
    validateStructuralAlignment(
      request,
      identityAlignment(request),
    ),
    {
      status: 'compatible',
      issues: [],
    },
  );
});

test('LT-REG-217: blocks overlap across separate branches', () => {
  const request = fixture(
    '<p><b><i>Alpha</i></b> and <strong><em>Bravo</em></strong>.</p>',
    'Alpha and Bravo.',
  );

  assert.equal(request.projections.length, 4);

  const first = request.projections.find(
    projection => projection.annotation.tagName === 'b',
  );

  const firstChild = request.projections.find(
    projection => projection.annotation.tagName === 'i',
  );

  const second = request.projections.find(
    projection => projection.annotation.tagName === 'strong',
  );

  const secondChild = request.projections.find(
    projection => projection.annotation.tagName === 'em',
  );

  for (const projection of [
    first,
    firstChild,
    second,
    secondChild,
  ]) {
    assert.ok(projection);
    assert.equal(projection.status, 'resolved');
  }

  const report = validateStructuralAlignment(
    request,
    result([
      matchProjection(first, 0, 10),
      matchProjection(firstChild, 2, 8),
      matchProjection(second, 5, 15),
      matchProjection(secondChild, 6, 12),
    ]),
  );

  assertStructuralIssue(
    report,
    'target-independent-overlap',
    [
      firstChild.annotation.id,
      secondChild.annotation.id,
    ],
  );
});

test('LT-REG-218: blocks crossing independent roots', () => {
  const request = fixture(
    '<p><i>Alpha</i> and <b>Bravo</b>.</p>',
    'Alpha and Bravo.',
  );

  assert.equal(request.projections.length, 2);

  const [left, right] = request.projections;

  assert.equal(left.status, 'resolved');
  assert.equal(right.status, 'resolved');

  assert.equal(
    left.annotation.parentAnnotationId,
    undefined,
  );

  assert.equal(
    right.annotation.parentAnnotationId,
    undefined,
  );

  const report = validateStructuralAlignment(
    request,
    result([
      matchProjection(left, 0, 8),
      matchProjection(right, 5, 15),
    ]),
  );

  assertStructuralIssue(
    report,
    'target-independent-overlap',
    [left.annotation.id, right.annotation.id],
  );
});

function anchorFixture() {
  const request = fixture(
    '<p><a id="page_1"></a><i>Alpha</i></p>',
    'Alpha',
  );

  const anchor = request.projections.find(
    projection => projection.annotation.tagName === 'a',
  );

  const emphasis = request.projections.find(
    projection => projection.annotation.tagName === 'i',
  );

  assert.equal(request.projections.length, 2);

  assert.ok(anchor);
  assert.ok(emphasis);

  assert.equal(anchor.status, 'resolved');
  assert.equal(emphasis.status, 'resolved');

  assert.deepEqual(
    anchor.sourceRange,
    { start: 0, end: 0 },
  );

  assert.deepEqual(
    emphasis.sourceRange,
    { start: 0, end: 5 },
  );

  return { request, anchor, emphasis };
}

function anchorAlignment(anchor, emphasis, position) {
  return result([
    matchProjection(anchor, position, position),
    matchProjection(emphasis),
  ]);
}

function twoAnchorFixture() {
  const request = fixture(
    '<p><a id="page_1"></a>Alpha<a id="page_2"></a></p>',
    'Alpha',
  );

  assert.equal(request.projections.length, 2);

  const first = request.projections.find(
    projection =>
      projection.annotation.attributes.id === 'page_1',
  );

  const second = request.projections.find(
    projection =>
      projection.annotation.attributes.id === 'page_2',
  );

  assert.ok(first);
  assert.ok(second);

  assert.equal(first.status, 'resolved');
  assert.equal(second.status, 'resolved');

  assert.deepEqual(
    first.sourceRange,
    { start: 0, end: 0 },
  );

  assert.deepEqual(
    second.sourceRange,
    { start: 5, end: 5 },
  );

  return { request, first, second };
}

test('LT-REG-219: accepts an anchor at an independent range start', () => {
  const { request, anchor, emphasis } = anchorFixture();

  assert.deepEqual(
    validateStructuralAlignment(
      request,
      anchorAlignment(anchor, emphasis, 0),
    ),
    {
      status: 'compatible',
      issues: [],
    },
  );
});

test('LT-REG-220: accepts an anchor at an independent range end', () => {
  const { request, anchor, emphasis } = anchorFixture();

  assert.deepEqual(
    validateStructuralAlignment(
      request,
      anchorAlignment(anchor, emphasis, 5),
    ),
    {
      status: 'compatible',
      issues: [],
    },
  );
});

test('LT-REG-221: blocks an anchor inside an independent target range', () => {
  const { request, anchor, emphasis } = anchorFixture();

  const report = validateStructuralAlignment(
    request,
    anchorAlignment(anchor, emphasis, 2),
  );

  assertStructuralIssue(
    report,
    'target-independent-anchor-interior',
    [anchor.annotation.id, emphasis.annotation.id],
  );
});

test('LT-REG-222: blocks an anchor inside an independent source range', () => {
  const { request, anchor, emphasis } = anchorFixture();

  const invalid = replaceProjection(
    request,
    anchor.annotation.id,
    projection => ({
      ...projection,
      sourceRange: { start: 2, end: 2 },
    }),
  );

  const report = validateStructuralAlignment(
    invalid,
    identityAlignment(request),
  );

  assertStructuralIssue(
    report,
    'source-independent-anchor-interior',
    [anchor.annotation.id, emphasis.annotation.id],
  );
});

test('LT-REG-223: accepts an anchor inside its ancestor', () => {
  const request = fixture(
    '<p><b>Al<a id="page_1"></a>pha</b></p>',
    'Alpha',
  );

  const parent = request.projections.find(
    projection => projection.annotation.tagName === 'b',
  );

  const anchor = request.projections.find(
    projection => projection.annotation.tagName === 'a',
  );

  assert.ok(parent);
  assert.ok(anchor);

  assert.equal(parent.status, 'resolved');
  assert.equal(anchor.status, 'resolved');

  assert.equal(
    anchor.annotation.parentAnnotationId,
    parent.annotation.id,
  );

  assert.deepEqual(
    anchor.sourceRange,
    { start: 2, end: 2 },
  );

  assert.deepEqual(
    validateStructuralAlignment(
      request,
      identityAlignment(request),
    ),
    {
      status: 'compatible',
      issues: [],
    },
  );
});

test('LT-REG-224: accepts coincident anchors at the same original boundary', () => {
  const { request, first, second } = twoAnchorFixture();

  const coincident = replaceProjection(
    request,
    second.annotation.id,
    projection => ({
      ...projection,
      sourceRange: { start: 0, end: 0 },
    }),
  );

  assert.deepEqual(
    validateStructuralAlignment(
      coincident,
      result([
        matchProjection(first, 0, 0),
        matchProjection(second, 0, 0),
      ]),
    ),
    {
      status: 'compatible',
      issues: [],
    },
  );
});

test('LT-REG-225: accepts preserved relative anchor order', () => {
  const { request } = twoAnchorFixture();

  assert.deepEqual(
    validateStructuralAlignment(
      request,
      identityAlignment(request),
    ),
    {
      status: 'compatible',
      issues: [],
    },
  );
});

test('LT-REG-226: blocks inverted relative anchor order', () => {
  const { request, first, second } = twoAnchorFixture();

  const report = validateStructuralAlignment(
    request,
    result([
      matchProjection(first, 5, 5),
      matchProjection(second, 0, 0),
    ]),
  );

  assertStructuralIssue(
    report,
    'target-anchor-order-violation',
    [first.annotation.id, second.annotation.id],
  );
});

import * as reconstructionModule
  from '../dist/alignment/structuralValidation.js';

function evaluateEligibility(request, alignment) {
  assert.equal(
    typeof reconstructionModule.evaluateReconstructionEligibility,
    'function',
    'Reconstruction eligibility function must exist.',
  );

  return reconstructionModule.evaluateReconstructionEligibility(
    request,
    alignment,
  );
}

function assertEligibilityIssue(report, code, ids) {
  assert.equal(report.status, 'blocked');

  const issue = report.issues.find(
    item =>
      item.code === code &&
      ids.every(id => item.annotationIds.includes(id)),
  );

  assert.ok(issue, `Expected eligibility issue: ${code}`);
  assert.ok(issue.message.trim());
}

function classifiedFixture(role, evidence = 'explicit') {
  const original = fixture();
  const id = original.projections[0].annotation.id;

  return replaceProjection(
    original,
    id,
    projection => ({
      ...projection,
      annotation: {
        ...projection.annotation,
        classification: {
          role,
          evidence,
          reason: 'Eligibility classification fixture.',
        },
      },
    }),
  );
}

test('LT-REG-227: accepts reconstruction candidate without annotations', () => {
  const request = fixture(
    '<p>Read this book.</p>',
    'Leia este livro.',
  );

  assert.deepEqual(
    evaluateEligibility(request, result([])),
    {
      status: 'eligible',
      issues: [],
    },
  );
});

test('LT-REG-228: accepts structurally compatible emphasis', () => {
  const request = fixture();

  assert.equal(
    request.projections[0].annotation.classification.role,
    'emphasis',
  );

  assert.deepEqual(
    evaluateEligibility(
      request,
      identityAlignment(request),
    ),
    {
      status: 'eligible',
      issues: [],
    },
  );
});

test('LT-REG-229: accepts structurally compatible typography', () => {
  const request = fixture(
    '<p>Read <span class="smallcaps">this</span> book.</p>',
    'Read this book.',
  );

  assert.equal(
    request.projections[0].annotation.classification.role,
    'typographic',
  );

  assert.deepEqual(
    evaluateEligibility(
      request,
      identityAlignment(request),
    ),
    {
      status: 'eligible',
      issues: [],
    },
  );
});

test('LT-REG-230: blocks structurally incompatible alignment', () => {
  const request = fixture();
  const id = request.projections[0].annotation.id;

  const alignment = result([
    {
      annotationId: id,
      status: 'unresolved',
      reason: 'No safe correspondence.',
    },
  ]);

  const report = evaluateEligibility(
    request,
    alignment,
  );

  assertEligibilityIssue(
    report,
    'unresolved-alignment',
    [id],
  );
});

test('LT-REG-231: requires specialized reference handling', () => {
  const request = fixture(
    '<p>Read <a href="chapter2.xhtml">this</a> book.</p>',
    'Read this book.',
  );

  assert.equal(
    request.projections[0].annotation.classification.role,
    'reference',
  );

  assertEligibilityIssue(
    evaluateEligibility(
      request,
      identityAlignment(request),
    ),
    'specialized-handling-required',
    [request.projections[0].annotation.id],
  );
});

test('LT-REG-232: requires specialized footnote handling', () => {
  const request = classifiedFixture('footnote-reference');

  assertEligibilityIssue(
    evaluateEligibility(
      request,
      identityAlignment(request),
    ),
    'specialized-handling-required',
    [request.projections[0].annotation.id],
  );
});

test('LT-REG-233: requires specialized candidate footnote handling', () => {
  const request = classifiedFixture(
    'footnote-candidate',
    'heuristic',
  );

  assertEligibilityIssue(
    evaluateEligibility(
      request,
      identityAlignment(request),
    ),
    'specialized-handling-required',
    [request.projections[0].annotation.id],
  );
});

test('LT-REG-234: requires specialized anchor handling', () => {
  const { request, anchor } = anchorFixture();

  assert.equal(
    anchor.annotation.classification.role,
    'anchor',
  );

  assertEligibilityIssue(
    evaluateEligibility(
      request,
      identityAlignment(request),
    ),
    'specialized-handling-required',
    [anchor.annotation.id],
  );
});

test('LT-REG-235: requires specialized resource handling', () => {
  const request = classifiedFixture('resource');

  assertEligibilityIssue(
    evaluateEligibility(
      request,
      identityAlignment(request),
    ),
    'specialized-handling-required',
    [request.projections[0].annotation.id],
  );
});

test('LT-REG-236: blocks unknown annotation roles', () => {
  const request = classifiedFixture(
    'unknown',
    'undetermined',
  );

  assertEligibilityIssue(
    evaluateEligibility(
      request,
      identityAlignment(request),
    ),
    'unsupported-annotation-role',
    [request.projections[0].annotation.id],
  );
});

test('LT-REG-237: blocks partially eligible passages', () => {
  const request = fixture(
    '<p><i>Alpha</i> and <a href="chapter2.xhtml">Bravo</a>.</p>',
    'Alpha and Bravo.',
  );

  const emphasis = request.projections.find(
    projection =>
      projection.annotation.classification.role === 'emphasis',
  );

  const reference = request.projections.find(
    projection =>
      projection.annotation.classification.role === 'reference',
  );

  assert.ok(emphasis);
  assert.ok(reference);

  const report = evaluateEligibility(
    request,
    identityAlignment(request),
  );

  assertEligibilityIssue(
    report,
    'specialized-handling-required',
    [reference.annotation.id],
  );

  assert.equal(
    report.issues.some(
      issue => issue.annotationIds.includes(
        emphasis.annotation.id,
      ),
    ),
    false,
  );
});

test('LT-REG-238: evaluates eligibility without mutating inputs', () => {
  const request = fixture();
  const alignment = identityAlignment(request);

  deepFreeze(request);
  deepFreeze(alignment);

  const first = evaluateEligibility(
    request,
    alignment,
  );

  const second = evaluateEligibility(
    request,
    alignment,
  );

  assert.deepEqual(first, second);
  assert.equal(first.status, 'eligible');
});

test('LT-REG-239: blocks annotations belonging to another passage', () => {
  const request = fixture();
  const id = request.projections[0].annotation.id;

  const invalid = replaceProjection(
    request,
    id,
    projection => ({
      ...projection,
      annotation: {
        ...projection.annotation,
        passageId: 'foreign-passage',
      },
    }),
  );

  assertEligibilityIssue(
    evaluateEligibility(
      invalid,
      identityAlignment(invalid),
    ),
    'source-passage-mismatch',
    [id],
  );
});

test('LT-REG-240: blocks inconsistent source projection text', () => {
  const request = fixture();
  const id = request.projections[0].annotation.id;

  const invalid = replaceProjection(
    request,
    id,
    projection => ({
      ...projection,
      annotation: {
        ...projection.annotation,
        sourceText: 'that',
      },
    }),
  );

  assertEligibilityIssue(
    evaluateEligibility(
      invalid,
      identityAlignment(invalid),
    ),
    'source-text-mismatch',
    [id],
  );
});

test('LT-REG-241: blocks duplicate XHTML element paths', () => {
  const request = fixture(
    '<p><i>Alpha</i> and <b>Bravo</b>.</p>',
    'Alpha and Bravo.',
  );

  assert.equal(request.projections.length, 2);

  const [first, second] = request.projections;

  assert.notEqual(
    first.annotation.elementPath,
    second.annotation.elementPath,
  );

  const invalid = replaceProjection(
    request,
    second.annotation.id,
    projection => ({
      ...projection,
      annotation: {
        ...projection.annotation,
        elementPath: first.annotation.elementPath,
      },
    }),
  );

  assertEligibilityIssue(
    evaluateEligibility(
      invalid,
      identityAlignment(invalid),
    ),
    'duplicate-element-path',
    [
      first.annotation.id,
      second.annotation.id,
    ],
  );
});

test('LT-REG-242: requires specialized handling for empty emphasis', () => {
  const { request, anchor } = anchorFixture();

  const emptyEmphasis = replaceProjection(
    request,
    anchor.annotation.id,
    projection => ({
      ...projection,
      annotation: {
        ...projection.annotation,
        tagName: 'i',
        attributes: {},
        classification: {
          role: 'emphasis',
          evidence: 'explicit',
          reason: 'Empty emphasis fixture.',
        },
      },
    }),
  );

  assertEligibilityIssue(
    evaluateEligibility(
      emptyEmphasis,
      identityAlignment(emptyEmphasis),
    ),
    'specialized-handling-required',
    [anchor.annotation.id],
  );
});

test('LT-REG-243: rejects empty and whitespace-only source passages', () => {
  const request = fixture(
    '<p>Alpha</p>',
    'Bravo',
  );

  for (const text of ['', '   ']) {
    const invalid = {
      ...request,
      passage: {
        ...request.passage,
        text,
        characterCount: Array.from(text).length,
        segments: [],
      },
      projections: [],
    };

    assert.throws(
      () => evaluateEligibility(
        invalid,
        result([]),
      ),
      /Source passage must not be empty/i,
    );
  }
});

test('LT-REG-244: blocks source ranges splitting graphemes', () => {
  const request = fixture(
    '<p><i>e\u0301</i></p>',
    'Alpha',
  );

  const id = request.projections[0].annotation.id;

  const invalid = replaceProjection(
    request,
    id,
    projection => ({
      ...projection,
      sourceRange: { start: 0, end: 1 },
      annotation: {
        ...projection.annotation,
        sourceText: 'e',
      },
    }),
  );

  assertStructuralIssue(
    validateStructuralAlignment(
      invalid,
      identityAlignment(invalid),
    ),
    'unsafe-grapheme-boundary',
    [id],
  );
});

test('LT-REG-245: blocks dense overlaps without argument expansion failure', () => {
  const request = fixture(
    '<p><i>Alpha</i></p>',
    'Alpha',
  );

  const original = request.projections[0];

  const projections = Array.from(
    { length: 400 },
    (_, index) => ({
      ...original,
      annotation: {
        ...original.annotation,
        id: `dense-overlap-${index}`,
        elementPath: `/synthetic/i[${index}]`,
        parentAnnotationId: undefined,
      },
    }),
  );

  const dense = {
    ...request,
    projections,
  };

  const alignment = identityAlignment(dense);

  let report;

  assert.doesNotThrow(
    () => {
      report = validateStructuralAlignment(
        dense,
        alignment,
      );
    },
    'Dense overlaps must not cause argument expansion failure.',
  );

  assert.equal(report.status, 'blocked');

  assert.ok(
    report.issues.some(
      issue => issue.code === 'source-independent-overlap',
    ),
  );

  assert.ok(
    report.issues.some(
      issue => issue.code === 'target-independent-overlap',
    ),
  );
});
