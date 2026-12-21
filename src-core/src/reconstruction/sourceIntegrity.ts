import { EpubProcessor } from '../parser/epubProcessor.js';

import {
  buildPassageCoordinates,
} from '../alignment/textCoordinates.js';

import type {
  TextRange,
} from '../alignment/textCoordinates.js';

import type {
  ReconstructionRequest,
} from './reconstructionContract.js';

import {
  validateReconstructionRequest,
} from './reconstructionContract.js';

function rangesEqual(
  left: TextRange,
  right: TextRange,
): boolean {
  return (
    left.start === right.start &&
    left.end === right.end
  );
}

/**
 * Verifies that the supplied passage coordinates correspond
 * to a fresh extraction from the original XHTML chapter.
 *
 * This validation does not authorize XHTML mutation.
 * Annotation completeness is validated separately.
 */
export function validateSourcePassageIntegrity(
  request: ReconstructionRequest,
): void {
  validateReconstructionRequest(request);

  const {
    originalXhtml,
    chapterId,
    alignmentRequest,
  } = request;

  const supplied = alignmentRequest.passage;

  const processor = new EpubProcessor();

  const sourceSegments = processor
    .splitIntoBlocks(originalXhtml, chapterId)
    .flatMap(block => block.segments)
    .filter(segment =>
      segment.passageId === supplied.passageId,
    );

  if (sourceSegments.length === 0) {
    throw new Error('Source passage not found.');
  }

  const expected = buildPassageCoordinates(
    sourceSegments,
  );

  if (supplied.text !== expected.text) {
    throw new Error('Source passage text mismatch.');
  }

  if (
    supplied.characterCount !== expected.characterCount
  ) {
    throw new Error('Source character count mismatch.');
  }

  if (
    supplied.segments.length !== expected.segments.length
  ) {
    throw new Error('Source segment count mismatch.');
  }

  for (
    let index = 0;
    index < expected.segments.length;
    index += 1
  ) {
    const actualSegment = supplied.segments[index];
    const expectedSegment = expected.segments[index];

    if (
      actualSegment.segmentId !==
      expectedSegment.segmentId
    ) {
      throw new Error(
        `Source segment ID mismatch at index ${index}.`,
      );
    }

    if (
      !rangesEqual(
        actualSegment.textRange,
        expectedSegment.textRange,
      )
    ) {
      throw new Error(
        `Source text range mismatch at index ${index}.`,
      );
    }

    if (
      !rangesEqual(
        actualSegment.separatorRange,
        expectedSegment.separatorRange,
      )
    ) {
      throw new Error(
        `Source separator range mismatch at index ${index}.`,
      );
    }
  }
}
