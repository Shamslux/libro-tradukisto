import type {
  ChapterPatch,
} from './chapterComposition.js';

import {
  composeChapterPatches,
} from './chapterComposition.js';

import {
  locatePassage,
} from './reconstructionValidation.js';

import {
  validateStrictXml,
} from './strictXmlValidation.js';

import {
  assertWellFormedUnicode,
} from '../alignment/textCoordinates.js';

function blocked(reason: string): never {
  throw new Error(
    `Chapter patch extraction blocked: ${reason}`,
  );
}

/**
 * Extracts a lexical patch from an independently
 * reconstructed passage.
 *
 * This operation checks structural location and
 * lexical isolation. It does not independently
 * authorize semantic reconstruction.
 *
 * Both documents must represent the same original
 * chapter, with changes restricted to the selected
 * passage's inner XHTML.
 */
export function extractChapterPatch(
  originalXhtml: string,
  candidateXhtml: string,
  passageId: string,
): ChapterPatch {
  if (
    typeof originalXhtml !== 'string' ||
    typeof candidateXhtml !== 'string'
  ) {
    return blocked('Invalid chapter documents.');
  }

  if (
    typeof passageId !== 'string' ||
    !passageId.trim()
  ) {
    return blocked('Invalid passage ID.');
  }

  assertWellFormedUnicode(originalXhtml);
  assertWellFormedUnicode(candidateXhtml);
  assertWellFormedUnicode(passageId);

  validateStrictXml(originalXhtml);
  validateStrictXml(candidateXhtml);

  const original = locatePassage(
    originalXhtml,
    passageId,
  );

  const candidate = locatePassage(
    candidateXhtml,
    passageId,
  );

  if (
    original.prefix !== candidate.prefix ||
    original.suffix !== candidate.suffix
  ) {
    return blocked(
      'Changes outside the selected passage.',
    );
  }

  const start = original.prefix.length;

  const end =
    originalXhtml.length - original.suffix.length;

  const candidateStart = candidate.prefix.length;

  const candidateEnd =
    candidateXhtml.length - candidate.suffix.length;

  if (
    end <= start ||
    candidateEnd < candidateStart
  ) {
    return blocked('Invalid passage content range.');
  }

  const patch: ChapterPatch = {
    passageId,
    start,
    end,
    replacement: candidateXhtml.slice(
      candidateStart,
      candidateEnd,
    ),
  };

  // Independently verify that the extracted patch
  // reproduces the complete candidate exactly.
  const reproduced = composeChapterPatches(
    originalXhtml,
    [patch],
  );

  if (reproduced !== candidateXhtml) {
    return blocked(
      'Extracted patch does not reproduce the candidate.',
    );
  }

  return patch;
}
