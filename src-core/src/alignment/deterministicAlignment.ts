import type {
  AlignmentCandidate,
  AlignmentDecision,
  AlignmentRequest,
  AlignmentResult,
  AlignmentStrategy,
} from './alignmentContract.js';

import {
  assertWellFormedUnicode,
  countCodePoints,
  sliceTextRange,
} from './textCoordinates.js';

import type {
  TextRange,
} from './textCoordinates.js';

const STRATEGY_ID = 'deterministic-exact-v1';

interface TextBoundaries {
  readonly graphemes: ReadonlySet<number>;
  readonly words: ReadonlySet<number>;
}

function buildBoundaries(
  text: string,
): TextBoundaries {
  const graphemes = new Set<number>([0]);
  const words = new Set<number>([0]);

  const collect = (
    granularity: 'grapheme' | 'word',
    boundaries: Set<number>,
  ): void => {
    const segmenter = new Intl.Segmenter(
      undefined,
      { granularity },
    );

    let offset = 0;

    for (const part of segmenter.segment(text)) {
      offset += countCodePoints(part.segment);
      boundaries.add(offset);
    }
  };

  collect('grapheme', graphemes);
  collect('word', words);

  return { graphemes, words };
}

function isGraphemeSafe(
  range: TextRange,
  boundaries: TextBoundaries,
): boolean {
  return (
    boundaries.graphemes.has(range.start) &&
    boundaries.graphemes.has(range.end)
  );
}

function isWordSafe(
  range: TextRange,
  boundaries: TextBoundaries,
): boolean {
  return (
    isGraphemeSafe(range, boundaries) &&
    boundaries.words.has(range.start) &&
    boundaries.words.has(range.end)
  );
}

/**
 * Returns exact, case-sensitive occurrences using
 * Unicode code-point coordinates.
 *
 * No normalization, transliteration, or fuzzy matching.
 */
function findOccurrences(
  text: string,
  fragment: string,
): TextRange[] {
  if (!fragment) {
    return [];
  }

  const ranges: TextRange[] = [];

  let from = 0;

  while (from <= text.length) {
    const index = text.indexOf(fragment, from);

    if (index === -1) {
      break;
    }

    const start = countCodePoints(
      text.slice(0, index),
    );

    ranges.push({
      start,
      end: start + countCodePoints(fragment),
    });

    // Include overlapping occurrences.
    from = index + 1;
  }

  return ranges;
}

/**
 * Conservative first-pass alignment.
 *
 * Exact matches are proposals, not proof of
 * semantic equivalence or reconstruction safety.
 */
export const deterministicAlignment: AlignmentStrategy = {
  id: STRATEGY_ID,

  align(request: AlignmentRequest): AlignmentResult {
    const source = request.passage.text;
    const target = request.translatedText;

    assertWellFormedUnicode(source);
    assertWellFormedUnicode(target);

    const identical = source === target;

    const sourceBoundaries = buildBoundaries(source);
    const targetBoundaries = buildBoundaries(target);

    const decisions = request.projections.map(
      (projection): AlignmentDecision => {
        const annotationId = projection.annotation.id;

        const unresolved = (
          reason: string,
        ): AlignmentDecision => ({
          annotationId,
          status: 'unresolved',
          reason,
        });

        if (projection.status !== 'resolved') {
          return unresolved(
            `Source projection: ${projection.reason}`,
          );
        }

        const range = projection.sourceRange;

        if (!isGraphemeSafe(range, sourceBoundaries)) {
          return unresolved(
            'Source range splits a grapheme.',
          );
        }

        const fragment = sliceTextRange(
          source,
          range,
        );

        if (fragment !== projection.annotation.sourceText) {
          return unresolved(
            'Source annotation text mismatch.',
          );
        }

        if (identical) {
          return {
            annotationId,
            status: 'matched',
            candidate: {
              targetRange: { ...range },
              evidence: 'Identical complete passage.',
            },
          };
        }

        if (range.start === range.end) {
          return unresolved(
            'Zero-width annotation in changed passage.',
          );
        }

        if (!fragment.trim()) {
          return unresolved(
            'Whitespace-only annotation.',
          );
        }

        if (!isWordSafe(range, sourceBoundaries)) {
          return unresolved(
            'Source range splits a word.',
          );
        }

        const candidates: AlignmentCandidate[] =
          findOccurrences(target, fragment)
            .filter(candidate =>
              isWordSafe(candidate, targetBoundaries) &&
              sliceTextRange(target, candidate) === fragment,
            )
            .map(candidate => ({
              targetRange: candidate,
              evidence:
                'Exact case-sensitive text occurrence.',
            }));

        if (candidates.length === 0) {
          return unresolved(
            'No safe exact target occurrence.',
          );
        }

        if (candidates.length === 1) {
          return {
            annotationId,
            status: 'matched',
            candidate: candidates[0],
          };
        }

        return {
          annotationId,
          status: 'ambiguous',
          candidates,
        };
      },
    );

    return {
      strategyId: STRATEGY_ID,
      decisions,
    };
  },
};
