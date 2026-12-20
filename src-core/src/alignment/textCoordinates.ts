import type {
  TranslationSegment,
} from '../parser/epubProcessor.js';

/**
 * Half-open interval measured in Unicode code points.
 */
export interface TextRange {
  readonly start: number;
  readonly end: number;
}

export interface SegmentCoordinates {
  readonly segmentId: string;
  readonly textRange: TextRange;
  readonly separatorRange: TextRange;
}

export interface PassageCoordinates {
  readonly passageId: string;
  readonly text: string;
  readonly characterCount: number;
  readonly segments: readonly SegmentCoordinates[];
}

/**
 * Rejects isolated UTF-16 surrogate code units.
 * Valid supplementary Unicode characters remain accepted.
 */
export function assertWellFormedUnicode(text: string): void {
  if (/[\uD800-\uDFFF]/u.test(text)) {
    throw new Error('Malformed Unicode: isolated surrogate.');
  }
}

export function countCodePoints(text: string): number {
  return Array.from(text).length;
}

export function validateTextRange(
  range: TextRange,
  characterCount: number,
): void {
  if (
    !Number.isSafeInteger(characterCount) ||
    characterCount < 0 ||
    !Number.isSafeInteger(range.start) ||
    !Number.isSafeInteger(range.end) ||
    range.start < 0 ||
    range.end < range.start ||
    range.end > characterCount
  ) {
    throw new Error('Invalid text range.');
  }
}

export function sliceTextRange(
  text: string,
  range: TextRange,
): string {
  const characters = Array.from(text);

  validateTextRange(range, characters.length);

  return characters
    .slice(range.start, range.end)
    .join('');
}

/**
 * Builds coordinates for one complete linguistic passage.
 *
 * The first segment's separator is intentionally omitted,
 * matching renderSegmentPreview behavior.
 */
export function buildPassageCoordinates(
  segments: readonly TranslationSegment[],
): PassageCoordinates {
  if (segments.length === 0) {
    throw new Error('Passage must contain segments.');
  }

  const passageId = segments[0].passageId;

  if (!passageId.trim()) {
    throw new Error('Passage ID must not be empty.');
  }

  const identifiers = new Set<string>();
  const coordinates: SegmentCoordinates[] = [];
  const parts: string[] = [];

  let cursor = 0;

  for (const [index, segment] of segments.entries()) {
    if (segment.passageId !== passageId) {
      throw new Error('Segments belong to different passages.');
    }

    if (!segment.id.trim()) {
      throw new Error('Segment ID must not be empty.');
    }

    if (identifiers.has(segment.id)) {
      throw new Error('Duplicate segment ID.');
    }

    if (!segment.original.trim()) {
      throw new Error('Segment text must not be empty.');
    }

    if (
      typeof segment.separatorBefore !== 'string' ||
      /\S/u.test(segment.separatorBefore)
    ) {
      throw new Error('Invalid segment separator.');
    }

    assertWellFormedUnicode(segment.original);

    identifiers.add(segment.id);

    const separator =
      index === 0 ? '' : segment.separatorBefore;

    const separatorStart = cursor;

    parts.push(separator);
    cursor += countCodePoints(separator);

    const textStart = cursor;

    parts.push(segment.original);
    cursor += countCodePoints(segment.original);

    coordinates.push({
      segmentId: segment.id,
      separatorRange: {
        start: separatorStart,
        end: textStart,
      },
      textRange: {
        start: textStart,
        end: cursor,
      },
    });
  }

  return {
    passageId,
    text: parts.join(''),
    characterCount: cursor,
    segments: coordinates,
  };
}
