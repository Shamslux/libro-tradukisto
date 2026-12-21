import type {
  AlignmentRequest,
  AlignmentResult,
} from '../alignment/alignmentContract.js';

import {
  validateAlignmentResult,
} from '../alignment/alignmentContract.js';

import {
  assertWellFormedUnicode,
  countCodePoints,
} from '../alignment/textCoordinates.js';

/**
 * Input for reconstructing one semantic passage
 * within its original XHTML chapter.
 */
export interface ReconstructionRequest {
  readonly originalXhtml: string;
  readonly chapterId: string;
  readonly alignmentRequest: AlignmentRequest;
  readonly alignmentResult: AlignmentResult;
}

/**
 * Validates the basic reconstruction protocol.
 *
 * Contract validity does not authorize XHTML mutation.
 * Source identity, structural eligibility and XML safety
 * must be established separately.
 *
 * This function does not parse or modify XHTML.
 */
export function validateReconstructionRequest(
  request: ReconstructionRequest,
): void {
  const {
    originalXhtml,
    chapterId,
    alignmentRequest,
    alignmentResult,
  } = request;

  const {
    passage,
    translatedText,
  } = alignmentRequest;

  if (!originalXhtml.trim()) {
    throw new Error('Original XHTML must not be empty.');
  }

  if (!chapterId.trim()) {
    throw new Error('Chapter ID must not be empty.');
  }

  if (!passage.text.trim()) {
    throw new Error('Source passage must not be empty.');
  }

  if (!translatedText.trim()) {
    throw new Error('Translated text must not be empty.');
  }

  assertWellFormedUnicode(originalXhtml);
  assertWellFormedUnicode(passage.text);
  assertWellFormedUnicode(translatedText);

  const actualCharacterCount = countCodePoints(
    passage.text,
  );

  if (passage.characterCount !== actualCharacterCount) {
    throw new Error('Source character count mismatch.');
  }

  validateAlignmentResult(
    alignmentRequest,
    alignmentResult,
  );
}
