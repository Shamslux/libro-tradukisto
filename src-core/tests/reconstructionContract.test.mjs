import test from 'node:test';
import assert from 'node:assert/strict';

import {
  validateReconstructionRequest,
} from '../dist/reconstruction/reconstructionContract.js';

import {
  buildPassageCoordinates,
} from '../dist/alignment/textCoordinates.js';

function fixture() {
  const chapterId = 'reconstruction-contract-fixture';

  const passage = buildPassageCoordinates([
    {
      id: `${chapterId}::t0`,
      original: 'Alpha',
      path: '/html[0]/body[0]/p[0]/text[0]',
      passageId: `${chapterId}::passage0`,
      separatorBefore: '',
    },
  ]);

  return {
    originalXhtml:
      '<html xmlns="http://www.w3.org/1999/xhtml">' +
      '<body><p>Alpha</p></body></html>',
    chapterId,
    alignmentRequest: {
      passage,
      translatedText: 'Alfa',
      projections: [],
    },
    alignmentResult: {
      strategyId: 'reconstruction-fixture',
      decisions: [],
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

function withTranslation(request, translatedText) {
  return {
    ...request,
    alignmentRequest: {
      ...request.alignmentRequest,
      translatedText,
    },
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

test('LT-REG-246: accepts a valid reconstruction request', () => {
  const request = fixture();

  assert.doesNotThrow(() => {
    validateReconstructionRequest(request);
  });
});

test('LT-REG-247: rejects empty original XHTML', () => {
  for (const originalXhtml of ['', '   \n\t']) {
    assert.throws(
      () => validateReconstructionRequest({
        ...fixture(),
        originalXhtml,
      }),
      /Original XHTML must not be empty/i,
    );
  }
});

test('LT-REG-248: rejects an empty chapter identifier', () => {
  for (const chapterId of ['', '   ']) {
    assert.throws(
      () => validateReconstructionRequest({
        ...fixture(),
        chapterId,
      }),
      /Chapter ID must not be empty/i,
    );
  }
});

test('LT-REG-249: rejects an empty source passage', () => {
  for (const text of ['', '   ']) {
    const request = withPassage(fixture(), {
      text,
      characterCount: Array.from(text).length,
      segments: [],
    });

    assert.throws(
      () => validateReconstructionRequest(request),
      /Source passage must not be empty/i,
    );
  }
});

test('LT-REG-250: rejects an empty translated passage', () => {
  for (const translatedText of ['', '   \n']) {
    const request = withTranslation(
      fixture(),
      translatedText,
    );

    assert.throws(
      () => validateReconstructionRequest(request),
      /Translated text must not be empty/i,
    );
  }
});

test('LT-REG-251: rejects malformed Unicode in source input', () => {
  for (const malformed of ['\uD800', '\uDC00']) {
    const request = withPassage(fixture(), {
      text: `Alpha${malformed}`,
      characterCount: 6,
    });

    assert.throws(
      () => validateReconstructionRequest(request),
      /Malformed Unicode/i,
    );

    assert.throws(
      () => validateReconstructionRequest({
        ...fixture(),
        originalXhtml: `<p>${malformed}</p>`,
      }),
      /Malformed Unicode/i,
    );
  }
});

test('LT-REG-252: rejects malformed Unicode in translation', () => {
  for (const malformed of ['\uD800', '\uDC00']) {
    const request = withTranslation(
      fixture(),
      `Alfa${malformed}`,
    );

    assert.throws(
      () => validateReconstructionRequest(request),
      /Malformed Unicode/i,
    );
  }
});

test('LT-REG-253: rejects invalid alignment protocol', () => {
  const request = fixture();

  assert.throws(
    () => validateReconstructionRequest({
      ...request,
      alignmentResult: {
        ...request.alignmentResult,
        strategyId: '',
      },
    }),
    /Strategy ID must not be empty/i,
  );

  assert.throws(
    () => validateReconstructionRequest({
      ...request,
      alignmentResult: {
        ...request.alignmentResult,
        decisions: [
          {
            annotationId: 'unexpected-annotation',
            status: 'unresolved',
            reason: 'Fixture',
          },
        ],
      },
    }),
    /Incorrect alignment decision count/i,
  );
});

test('LT-REG-254: rejects inconsistent source character counts', () => {
  for (const characterCount of [
    4,
    6,
    -1,
    5.5,
    NaN,
    Infinity,
  ]) {
    const request = withPassage(fixture(), {
      characterCount,
    });

    assert.throws(
      () => validateReconstructionRequest(request),
      /Source character count mismatch/i,
    );
  }
});

test('LT-REG-255: preserves immutable reconstruction input', () => {
  const request = deepFreeze(fixture());
  const before = JSON.stringify(request);

  validateReconstructionRequest(request);
  validateReconstructionRequest(request);

  assert.equal(JSON.stringify(request), before);
});
