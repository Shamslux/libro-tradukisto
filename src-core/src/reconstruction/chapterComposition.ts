import {
  assertWellFormedUnicode,
} from '../alignment/textCoordinates.js';

/**
 * A replacement expressed in UTF-16 offsets relative
 * to one immutable original chapter.
 *
 * Offsets use half-open intervals: [start, end).
 */
export interface ChapterPatch {
  readonly passageId: string;
  readonly start: number;
  readonly end: number;
  readonly replacement: string;
}

function blocked(reason: string): never {
  throw new Error(
    `Chapter composition blocked: ${reason}`,
  );
}

/**
 * Tests whether a UTF-16 boundary divides a valid
 * surrogate pair.
 *
 * The source must already contain well-formed Unicode.
 */
function splitsSurrogatePair(
  source: string,
  offset: number,
): boolean {
  if (offset <= 0 || offset >= source.length) {
    return false;
  }

  const previous = source.charCodeAt(offset - 1);
  const next = source.charCodeAt(offset);

  return (
    previous >= 0xD800 &&
    previous <= 0xDBFF &&
    next >= 0xDC00 &&
    next <= 0xDFFF
  );
}

/**
 * Composes non-overlapping lexical replacements.
 *
 * This internal operation does not authorize XML
 * reconstruction or establish semantic correctness.
 *
 * Every range refers to the original chapter, never
 * to an intermediate translated document.
 */
export function composeChapterPatches(
  originalXhtml: string,
  patches: readonly ChapterPatch[],
): string {
  if (typeof originalXhtml !== 'string') {
    return blocked('Invalid original chapter.');
  }

  assertWellFormedUnicode(originalXhtml);

  if (!Array.isArray(patches)) {
    return blocked('Invalid chapter patch collection.');
  }

  const seen = new Set<string>();
  const ordered: ChapterPatch[] = [];

  for (const patch of patches) {
    if (
      typeof patch !== 'object' ||
      patch === null ||
      Array.isArray(patch)
    ) {
      return blocked('Invalid chapter patch.');
    }

    const {
      passageId,
      start,
      end,
      replacement,
    } = patch;

    if (
      typeof passageId !== 'string' ||
      !passageId.trim()
    ) {
      return blocked('Invalid passage ID.');
    }

    assertWellFormedUnicode(passageId);

    if (seen.has(passageId)) {
      return blocked(
        `Duplicate passage ID: ${passageId}`,
      );
    }

    seen.add(passageId);

    if (
      !Number.isSafeInteger(start) ||
      !Number.isSafeInteger(end) ||
      start < 0 ||
      end <= start ||
      end > originalXhtml.length
    ) {
      return blocked('Invalid chapter patch range.');
    }

    if (
      splitsSurrogatePair(originalXhtml, start) ||
      splitsSurrogatePair(originalXhtml, end)
    ) {
      return blocked(
        'Chapter patch range splits a surrogate pair.',
      );
    }

    if (typeof replacement !== 'string') {
      return blocked(
        'Invalid chapter patch replacement.',
      );
    }

    assertWellFormedUnicode(replacement);

    ordered.push({
      passageId,
      start,
      end,
      replacement,
    });
  }

  ordered.sort(
    (left, right) =>
      left.start - right.start ||
      left.end - right.end,
  );

  let previousEnd = 0;

  for (const patch of ordered) {
    if (patch.start < previousEnd) {
      return blocked(
        'Overlapping chapter patches.',
      );
    }

    previousEnd = patch.end;
  }

  if (ordered.length === 0) {
    return originalXhtml;
  }

  const parts: string[] = [];
  let cursor = 0;

  for (const patch of ordered) {
    parts.push(
      originalXhtml.slice(cursor, patch.start),
      patch.replacement,
    );

    cursor = patch.end;
  }

  parts.push(originalXhtml.slice(cursor));

  return parts.join('');
}
