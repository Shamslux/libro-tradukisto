import test from 'node:test';
import assert from 'node:assert/strict';

import * as publicApi from '../dist/index.js';

import {
  attemptReconstruction,
} from '../dist/reconstruction/safeReconstruction.js';

test('LT-REG-477: exposes safe reconstruction through the public API', () => {
  assert.equal(
    typeof publicApi.attemptReconstruction,
    'function',
  );
});

test('LT-REG-478: public reconstruction uses the validated implementation', () => {
  assert.equal(
    publicApi.attemptReconstruction,
    attemptReconstruction,
  );
});

test('LT-REG-479: internal reconstruction mechanisms remain encapsulated', () => {
  const internalNames = [
    'reconstructPassageContent',
    'reconstructChapterPassage',
    'validateReconstructedChapter',
    'validateStrictXml',
    'planReconstructionEvents',
    'validateSourceDomCoverage',
    'validateSourcePassageIntegrity',
    'validateSourceAnnotationIntegrity',
    'validateReconstructionRequest',
    'serializeXmlText',
  ];

  for (const name of internalNames) {
    assert.equal(
      Object.hasOwn(publicApi, name),
      false,
      `Unexpected public export: ${name}`,
    );
  }
});
