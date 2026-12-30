import test from 'node:test';
import assert from 'node:assert/strict';

import {
  validateContextualRequest,
} from '../dist/translation/contextualContract.js';

function fixture() {
  return {
    request: {
      originalXhtml:
        '<html xmlns="http://www.w3.org/1999/xhtml">' +
        '<body><p>Alpha</p></body></html>',
      chapterId: 'contextual-fixture',
      passageId: '/root[0]/html[0]/body[0]/p[0]',
      sourceLanguage: 'en',
      targetLanguage: 'pt',
    },
    dependencies: {
      transport: async () => {
        throw new Error('Transport must not be called.');
      },
      alignmentStrategy: {
        id: 'fixture-alignment',
        align() {
          throw new Error('Alignment must not be called.');
        },
      },
    },
  };
}

test('LT-REG-480: accepts a valid contextual request', () => {
  const { request, dependencies } = fixture();

  assert.doesNotThrow(() =>
    validateContextualRequest(request, dependencies),
  );
});

test('LT-REG-481: rejects blank original XHTML', () => {
  const { request, dependencies } = fixture();

  for (const originalXhtml of ['', ' \n\t']) {
    assert.throws(
      () => validateContextualRequest(
        { ...request, originalXhtml },
        dependencies,
      ),
      /Original XHTML must not be empty/i,
    );
  }
});

test('LT-REG-482: rejects blank chapter identifiers', () => {
  const { request, dependencies } = fixture();

  assert.throws(
    () => validateContextualRequest(
      { ...request, chapterId: ' ' },
      dependencies,
    ),
    /Chapter ID must not be empty/i,
  );
});

test('LT-REG-483: rejects blank passage identifiers', () => {
  const { request, dependencies } = fixture();

  assert.throws(
    () => validateContextualRequest(
      { ...request, passageId: ' ' },
      dependencies,
    ),
    /Passage ID must not be empty/i,
  );
});

test('LT-REG-484: rejects blank target languages', () => {
  const { request, dependencies } = fixture();

  assert.throws(
    () => validateContextualRequest(
      { ...request, targetLanguage: ' ' },
      dependencies,
    ),
    /Target language must not be empty/i,
  );
});

test('LT-REG-485: accepts omitted source language', () => {
  const { request, dependencies } = fixture();

  const { sourceLanguage, ...automatic } = request;

  assert.doesNotThrow(() =>
    validateContextualRequest(automatic, dependencies),
  );
});

test('LT-REG-486: rejects blank explicit source language', () => {
  const { request, dependencies } = fixture();

  assert.throws(
    () => validateContextualRequest(
      { ...request, sourceLanguage: ' ' },
      dependencies,
    ),
    /Source language must not be empty/i,
  );
});

test('LT-REG-487: rejects malformed Unicode', () => {
  const { request, dependencies } = fixture();

  for (const field of [
    'originalXhtml',
    'chapterId',
    'passageId',
    'sourceLanguage',
    'targetLanguage',
  ]) {
    assert.throws(
      () => validateContextualRequest(
        { ...request, [field]: 'Alpha\uD800' },
        dependencies,
      ),
      /Malformed Unicode/i,
    );
  }
});

test('LT-REG-488: rejects invalid injected dependencies', () => {
  const { request, dependencies } = fixture();

  assert.throws(
    () => validateContextualRequest(request, {
      ...dependencies,
      transport: null,
    }),
    /Invalid translation transport/i,
  );

  for (const alignmentStrategy of [
    null,
    { id: ' ', align() {} },
    { id: 'fixture', align: null },
  ]) {
    assert.throws(
      () => validateContextualRequest(request, {
        ...dependencies,
        alignmentStrategy,
      }),
      /Invalid alignment strategy/i,
    );
  }
});

test('LT-REG-489: preserves immutable inputs without executing dependencies', () => {
  const { request, dependencies } = fixture();

  Object.freeze(request);
  Object.freeze(dependencies.alignmentStrategy);
  Object.freeze(dependencies);

  const before = JSON.stringify(request);

  validateContextualRequest(request, dependencies);

  assert.equal(JSON.stringify(request), before);
});
