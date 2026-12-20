import type {
  AnnotationProjection,
} from './annotationProjection.js';

import type {
  PassageCoordinates,
  TextRange,
} from './textCoordinates.js';

import {
  countCodePoints,
  validateTextRange,
} from './textCoordinates.js';

export interface AlignmentRequest {
  readonly passage: PassageCoordinates;
  readonly translatedText: string;
  readonly projections: readonly AnnotationProjection[];
  readonly sourceLanguage?: string;
  readonly targetLanguage?: string;
}

export interface AlignmentCandidate {
  readonly targetRange: TextRange;
  readonly evidence: string;
}

export type AlignmentDecision =
  | {
      readonly annotationId: string;
      readonly status: 'matched';
      readonly candidate: AlignmentCandidate;
    }
  | {
      readonly annotationId: string;
      readonly status: 'ambiguous';
      readonly candidates: readonly AlignmentCandidate[];
    }
  | {
      readonly annotationId: string;
      readonly status: 'unresolved';
      readonly reason: string;
    };

export interface AlignmentResult {
  readonly strategyId: string;
  readonly decisions: readonly AlignmentDecision[];
}

export interface AlignmentStrategy {
  readonly id: string;

  align(
    request: AlignmentRequest,
  ): AlignmentResult | Promise<AlignmentResult>;
}

/**
 * Validates the basic alignment protocol.
 *
 * This does not establish semantic correctness,
 * grapheme safety, nesting compatibility, or
 * authorization to reconstruct XHTML.
 */
export function validateAlignmentResult(
  request: AlignmentRequest,
  result: AlignmentResult,
): void {
  if (!result.strategyId.trim()) {
    throw new Error('Strategy ID must not be empty.');
  }

  const sourceLength = countCodePoints(request.passage.text);

  const expected = new Map<
    string,
    AnnotationProjection
  >();

  for (const projection of request.projections) {
    const id = projection.annotation.id;

    if (!id.trim()) {
      throw new Error('Annotation ID must not be empty.');
    }

    if (expected.has(id)) {
      throw new Error('Duplicate projection ID.');
    }

    if (projection.status === 'resolved') {
      validateTextRange(projection.sourceRange, sourceLength);
    }

    expected.set(id, projection);
  }

  if (result.decisions.length !== expected.size) {
    throw new Error('Incorrect alignment decision count.');
  }

  const seen = new Set<string>();

  const targetLength = countCodePoints(
    request.translatedText,
  );

  const validateCandidate = (
    candidate: AlignmentCandidate,
    projection: AnnotationProjection,
  ): void => {
    if (projection.status !== 'resolved') {
      throw new Error(
        'Cannot align an unresolved source projection.',
      );
    }

    validateTextRange(
      candidate.targetRange,
      targetLength,
    );

    if (!candidate.evidence.trim()) {
      throw new Error('Candidate evidence must not be empty.');
    }

    const sourceIsEmpty =
      projection.sourceRange.start ===
      projection.sourceRange.end;

    const targetIsEmpty =
      candidate.targetRange.start ===
      candidate.targetRange.end;

    if (sourceIsEmpty !== targetIsEmpty) {
      throw new Error('Incompatible range cardinality.');
    }
  };

  for (const decision of result.decisions) {
    const projection = expected.get(
      decision.annotationId,
    );

    if (!projection) {
      throw new Error('Unexpected alignment annotation ID.');
    }

    if (seen.has(decision.annotationId)) {
      throw new Error('Duplicate alignment decision.');
    }

    seen.add(decision.annotationId);

    switch (decision.status) {
      case 'matched':
        validateCandidate(
          decision.candidate,
          projection,
        );
        break;

      case 'ambiguous': {
        if (decision.candidates.length < 2) {
          throw new Error(
            'Ambiguous decisions require multiple candidates.',
          );
        }

        const ranges = new Set<string>();

        for (const candidate of decision.candidates) {
          validateCandidate(candidate, projection);

          const { start, end } = candidate.targetRange;
          const key = `${start}:${end}`;

          if (ranges.has(key)) {
            throw new Error('Duplicate candidate range.');
          }

          ranges.add(key);
        }

        break;
      }

      case 'unresolved':
        if (!decision.reason.trim()) {
          throw new Error(
            'Unresolved decisions require a reason.',
          );
        }
        break;

      default:
        throw new Error('Unknown alignment decision status.');
    }
  }
}

/**
 * Executes an injected strategy without modifying XHTML.
 */
export async function runAlignment(
  request: AlignmentRequest,
  strategy: AlignmentStrategy,
): Promise<AlignmentResult> {
  if (!strategy.id.trim()) {
    throw new Error('Strategy ID must not be empty.');
  }

  if (!request.translatedText.trim()) {
    throw new Error('Translated text must not be empty.');
  }

  const result = await strategy.align(request);

  if (result.strategyId !== strategy.id) {
    throw new Error('Alignment strategy ID mismatch.');
  }

  validateAlignmentResult(request, result);

  return result;
}
