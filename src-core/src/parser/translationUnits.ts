import {
  renderSegmentPreview,
} from './epubProcessor.js';

import type {
  TranslationSegment,
} from './epubProcessor.js';

/**
 * A linguistic passage independent of the original
 * XHTML text-node boundaries.
 */
export interface TranslationUnit {
  readonly id: string;
  readonly passageId: string;
  readonly text: string;
  readonly segmentIds: readonly string[];
  readonly characterCount: number;
  readonly exceedsLimit: boolean;
}

/**
 * Builds complete linguistic passages without modifying
 * structural segments or redistributing translated text.
 *
 * Oversized passages are retained and explicitly flagged.
 */
export function buildTranslationUnits(
  segments: readonly TranslationSegment[],
  maxCharacters = 2500,
): TranslationUnit[] {
  if (!Number.isInteger(maxCharacters) || maxCharacters < 1) {
    throw new Error('maxCharacters must be a positive integer.');
  }

  const units: TranslationUnit[] = [];
  const seenIds = new Set<string>();
  let current: TranslationSegment[] = [];

  const flush = (): void => {
    if (!current.length) return;

    const first = current[0];
    const text = renderSegmentPreview(current);
    const characterCount = Array.from(text).length;

    units.push({
      id: `${first.id}::unit`,
      passageId: first.passageId,
      text,
      segmentIds: current.map(segment => segment.id),
      characterCount,
      exceedsLimit: characterCount > maxCharacters,
    });

    current = [];
  };

  for (const segment of segments) {
    if (!segment.id.trim() || !segment.passageId.trim()) {
      throw new Error('Invalid segment or passage identifier.');
    }

    if (!segment.original.trim()) {
      throw new Error(`Empty source segment: ${segment.id}`);
    }

    if (seenIds.has(segment.id)) {
      throw new Error(`Duplicate source segment: ${segment.id}`);
    }

    seenIds.add(segment.id);

    if (
      current.length &&
      current[0].passageId !== segment.passageId
    ) {
      flush();
    }

    current.push(segment);
  }

  flush();
  return units;
}
