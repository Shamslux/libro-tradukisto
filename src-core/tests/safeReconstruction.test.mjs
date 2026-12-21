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
  reconstructChapterPassage,
} from '../dist/reconstruction/chapterReconstruction.js';

const processor = new EpubProcessor();

const prefix =
  '<html xmlns="http://www.w3.org/1999/xhtml"><body>';

const suffix = '</body></html>';

function fixture(
  originalXhtml,
  translatedText,
  targetRanges = [],
  passageIndex = 0,
) {
  const chapterId = 'chapter-reconstruction-fixture';

  const segments = processor
    .splitIntoBlocks(originalXhtml, chapterId)
    .flatMap(block => block.segments);

  const passageIds = [
    ...new Set(segments.map(segment => segment.passageId)),
  ];

  const passageId = passageIds[passageIndex];

  assert.ok(passageId);

  const passage = buildPassageCoordinates(
    segments.filter(segment => segment.passageId === passageId),
  );

  const annotations = processor
    .extractInlineAnnotations(originalXhtml, chapterId)
    .filter(annotation => annotation.passageId === passageId);

  const projections = projectAnnotations(passage, annotations);

  assert.equal(projections.length, targetRanges.length);

  const decisions = projections.map((projection, index) => {
    assert.equal(projection.status, 'resolved');

    return {
      annotationId: projection.annotation.id,
      status: 'matched',
      candidate: {
        targetRange: {
          start: targetRanges[index][0],
          end: targetRanges[index][1],
        },
        evidence: 'Explicit chapter reconstruction fixture',
      },
    };
  });

  return {
    originalXhtml,
    chapterId,
    alignmentRequest: {
      passage,
      translatedText,
      projections,
    },
    alignmentResult: {
      strategyId: 'chapter-reconstruction-fixture',
      decisions,
    },
  };
}




import {
  attemptReconstruction,
} from '../dist/reconstruction/safeReconstruction.js';

function reconstructed(request, expected) {
  const result = attemptReconstruction(request);

  assert.equal(result.status, 'reconstructed');
  assert.equal(result.xhtml, expected);
  assert.equal(Object.hasOwn(result, 'issues'), false);

  return result;
}

function blocked(request, expectedCode) {
  const result = attemptReconstruction(request);

  assert.equal(result.status, 'blocked');
  assert.equal(Object.hasOwn(result, 'xhtml'), false);
  assert.ok(Array.isArray(result.issues));
  assert.ok(result.issues.length > 0);

  for (const issue of result.issues) {
    assert.equal(typeof issue.code, 'string');
    assert.equal(typeof issue.message, 'string');
    assert.ok(issue.message.trim().length > 0);
    assert.ok(Array.isArray(issue.annotationIds));
  }

  if (expectedCode !== undefined) {
    assert.ok(
      result.issues.some(issue => issue.code === expectedCode),
      JSON.stringify(result.issues),
    );
  }

  return result;
}

function freezeDeep(value) {
  if (value !== null && typeof value === 'object') {
    for (const child of Object.values(value)) {
      freezeDeep(child);
    }

    Object.freeze(value);
  }

  return value;
}

function withDecisions(request, decisions) {
  return {
    ...request,
    alignmentResult: {
      ...request.alignmentResult,
      decisions,
    },
  };
}

test('LT-REG-445: safely reconstructs plain passages', () => {
  const source = prefix + '<p>Alpha</p>' + suffix;

  reconstructed(
    fixture(source, 'Alfa'),
    prefix + '<p>Alfa</p>' + suffix,
  );
});

test('LT-REG-446: safely reconstructs inline emphasis', () => {
  const source = prefix + '<p><i>Alpha</i></p>' + suffix;

  reconstructed(
    fixture(source, 'Alfa', [[0, 4]]),
    prefix + '<p><i>Alfa</i></p>' + suffix,
  );
});

test('LT-REG-447: safely reconstructs nested formatting', () => {
  const source =
    prefix + '<p><b><i>Alpha</i></b></p>' + suffix;

  reconstructed(
    fixture(source, 'Alfa', [[0, 4], [0, 4]]),
    prefix + '<p><b><i>Alfa</i></b></p>' + suffix,
  );
});

test('LT-REG-448: preserves surrounding chapter content', () => {
  const source =
    prefix +
    '<p>Before</p><p>Alpha</p><img src="cover.jpg"/>' +
    '<p>After</p>' + suffix;

  reconstructed(
    fixture(source, 'Alfa', [], 1),
    prefix +
    '<p>Before</p><p>Alfa</p><img src="cover.jpg"/>' +
    '<p>After</p>' + suffix,
  );
});

test('LT-REG-449: safely escapes translated XML characters', () => {
  const source = prefix + '<p>Alpha</p>' + suffix;

  reconstructed(
    fixture(source, 'A & B < C'),
    prefix + '<p>A &amp; B &lt; C</p>' + suffix,
  );
});

test('LT-REG-450: blocks an empty original document', () => {
  const request = fixture(
    prefix + '<p>Alpha</p>' + suffix,
    'Alfa',
  );

  blocked(
    { ...request, originalXhtml: '' },
    'invalid-request',
  );
});

test('LT-REG-451: blocks an empty chapter identifier', () => {
  const request = fixture(
    prefix + '<p>Alpha</p>' + suffix,
    'Alfa',
  );

  blocked(
    { ...request, chapterId: '' },
    'invalid-request',
  );
});

test('LT-REG-452: blocks empty translated text', () => {
  const request = fixture(
    prefix + '<p>Alpha</p>' + suffix,
    'Alfa',
  );

  blocked(
    {
      ...request,
      alignmentRequest: {
        ...request.alignmentRequest,
        translatedText: ' ',
      },
    },
    'invalid-request',
  );
});

test('LT-REG-453: blocks missing alignment decisions', () => {
  const request = fixture(
    prefix + '<p><i>Alpha</i></p>' + suffix,
    'Alfa',
    [[0, 4]],
  );

  blocked(
    withDecisions(request, []),
    'invalid-request',
  );
});

test('LT-REG-454: blocks malformed original XML', () => {
  const request = fixture(
    prefix + '<p>Alpha</p>' + suffix,
    'Alfa',
  );

  blocked(
    {
      ...request,
      originalXhtml:
        prefix + '<p>Alpha</p><img src=cover.jpg/>' + suffix,
    },
    'invalid-source-xml',
  );
});

test('LT-REG-455: blocks unsupported internal DTD subsets', () => {
  const request = fixture(
    prefix + '<p>Alpha</p>' + suffix,
    'Alfa',
  );

  blocked(
    {
      ...request,
      originalXhtml:
        '<!DOCTYPE html [<!ENTITY custom "Alpha">]>' +
        request.originalXhtml,
    },
    'invalid-source-xml',
  );
});

test('LT-REG-456: blocks unresolved formatting alignment', () => {
  const request = fixture(
    prefix + '<p><i>Alpha</i></p>' + suffix,
    'Alfa',
    [[0, 4]],
  );

  const annotationId =
    request.alignmentResult.decisions[0].annotationId;

  const result = blocked(
    withDecisions(request, [{
      annotationId,
      status: 'unresolved',
      reason: 'No reliable target correspondence',
    }]),
    'ineligible-alignment',
  );

  assert.ok(
    result.issues.some(
      issue => issue.annotationIds.includes(annotationId),
    ),
  );
});

test('LT-REG-457: blocks ambiguous formatting alignment', () => {
  const request = fixture(
    prefix + '<p><i>Alpha</i></p>' + suffix,
    'Alfa Alfa',
    [[0, 4]],
  );

  const annotationId =
    request.alignmentResult.decisions[0].annotationId;

  blocked(
    withDecisions(request, [{
      annotationId,
      status: 'ambiguous',
      candidates: [
        {
          targetRange: { start: 0, end: 4 },
          evidence: 'First occurrence',
        },
        {
          targetRange: { start: 5, end: 9 },
          evidence: 'Second occurrence',
        },
      ],
    }]),
    'ineligible-alignment',
  );
});

test('LT-REG-458: blocks crossing independent formatting', () => {
  const request = fixture(
    prefix + '<p><i>Alpha</i> <b>Beta</b></p>' + suffix,
    'Alfa Beta',
    [[0, 6], [3, 9]],
  );

  blocked(request, 'ineligible-alignment');
});

test('LT-REG-459: blocks unsupported content within a passage', () => {
  const source =
    prefix + '<p>Alpha<!-- keep -->Beta</p>' + suffix;

  blocked(
    fixture(source, 'Alfa Beta'),
    'reconstruction-failed',
  );
});

test('LT-REG-460: blocks invalid XML characters in translation', () => {
  const request = fixture(
    prefix + '<p>Alpha</p>' + suffix,
    'Alfa\u0000',
  );

  blocked(request, 'reconstruction-failed');
});

test('LT-REG-461: blocks inconsistent source passage identity', () => {
  const request = fixture(
    prefix + '<p>Alpha</p>' + suffix,
    'Alfa',
  );

  blocked(
    {
      ...request,
      originalXhtml:
        prefix + '<p>Omega</p>' + suffix,
    },
    'reconstruction-failed',
  );
});

test('LT-REG-462: does not mutate successful reconstruction inputs', () => {
  const request = fixture(
    prefix + '<p><i>Alpha</i></p>' + suffix,
    'Alfa',
    [[0, 4]],
  );

  const before = JSON.stringify(request);

  freezeDeep(request);

  reconstructed(
    request,
    prefix + '<p><i>Alfa</i></p>' + suffix,
  );

  assert.equal(JSON.stringify(request), before);
});

test('LT-REG-463: does not mutate blocked reconstruction inputs', () => {
  const request = fixture(
    prefix + '<p>Alpha</p>' + suffix,
    'Alfa\u0000',
  );

  const before = JSON.stringify(request);

  freezeDeep(request);

  blocked(request, 'reconstruction-failed');

  assert.equal(JSON.stringify(request), before);
});

test('LT-REG-464: never returns partial XHTML for blocked results', () => {
  const request = fixture(
    prefix + '<p>Alpha</p>' + suffix,
    'Alfa\u0000',
  );

  const first = blocked(request);
  const second = blocked(request);

  assert.deepEqual(first, second);

  assert.deepEqual(
    Object.keys(first).sort(),
    ['issues', 'status'],
  );

  assert.equal(request.originalXhtml,
    prefix + '<p>Alpha</p>' + suffix,
  );
});


test('LT-REG-475: blocks parser disagreement without returning candidate XHTML', () => {
  const source =
    prefix +
    '<p><i title="A\tB">Alpha</i></p>' +
    suffix;

  const request = fixture(
    source,
    'Alfa',
    [[0, 4]],
  );

  const before = JSON.stringify(request);

  freezeDeep(request);

  blocked(request, 'validation-failed');

  assert.equal(JSON.stringify(request), before);
});

test('LT-REG-476: safely reconstructs encoded carriage returns', () => {
  const source = prefix + '<p>Alpha</p>' + suffix;

  reconstructed(
    fixture(source, 'A\r\nB'),
    prefix + '<p>A&#xD;\nB</p>' + suffix,
  );
});
