import type {
  InlineAnnotation,
} from '../parser/inlineAnnotations.js';

import type {
  PassageCoordinates,
  TextRange,
} from './textCoordinates.js';

import {
  sliceTextRange,
} from './textCoordinates.js';

export type ProjectionFailureReason =
  | 'unassigned-passage'
  | 'passage-mismatch'
  | 'missing-segment'
  | 'noncontiguous-segments'
  | 'source-text-mismatch'
  | 'missing-neighbor'
  | 'nonadjacent-neighbors'
  | 'ambiguous-boundary'
  | 'missing-boundary';

export type AnnotationProjection =
  | {
      readonly annotation: InlineAnnotation;
      readonly status: 'resolved';
      readonly sourceRange: TextRange;
    }
  | {
      readonly annotation: InlineAnnotation;
      readonly status: 'unresolved';
      readonly reason: ProjectionFailureReason;
    };

/**
 * Projects annotations onto one complete linguistic passage.
 *
 * Inputs must originate from the same source document.
 * Resolved coordinates describe the linguistic text,
 * not byte offsets or positions in serialized XHTML.
 */
export function projectAnnotations(
  passage: PassageCoordinates,
  annotations: readonly InlineAnnotation[],
): AnnotationProjection[] {
  const indices = new Map(
    passage.segments.map(
      (segment, index) => [segment.segmentId, index],
    ),
  );

  const seen = new Set<string>();

  for (const annotation of annotations) {
    if (!annotation.id.trim()) {
      throw new Error('Annotation ID must not be empty.');
    }

    if (seen.has(annotation.id)) {
      throw new Error('Duplicate annotation ID.');
    }

    seen.add(annotation.id);
  }

  return annotations.map(
    (annotation): AnnotationProjection => {
      const unresolved = (
        reason: ProjectionFailureReason,
      ): AnnotationProjection => ({
        annotation,
        status: 'unresolved',
        reason,
      });

      const resolved = (
        start: number,
        end: number,
      ): AnnotationProjection => ({
        annotation,
        status: 'resolved',
        sourceRange: { start, end },
      });

      if (!annotation.passageId) {
        return unresolved('unassigned-passage');
      }

      if (annotation.passageId !== passage.passageId) {
        return unresolved('passage-mismatch');
      }

      if (annotation.segmentIds.length > 0) {
        const positions: number[] = [];

        for (const id of annotation.segmentIds) {
          const index = indices.get(id);

          if (index === undefined) {
            return unresolved('missing-segment');
          }

          positions.push(index);
        }

        for (let i = 1; i < positions.length; i++) {
          if (positions[i] !== positions[i - 1] + 1) {
            return unresolved('noncontiguous-segments');
          }
        }

        const first = passage.segments[positions[0]];

        const last = passage.segments[
          positions[positions.length - 1]
        ];

        const range = {
          start: first.textRange.start,
          end: last.textRange.end,
        };

        if (
          sliceTextRange(passage.text, range) !==
          annotation.sourceText
        ) {
          return unresolved('source-text-mismatch');
        }

        return resolved(range.start, range.end);
      }

      if (annotation.sourceText !== '') {
        return unresolved('source-text-mismatch');
      }

      const previousId = annotation.previousSegmentId;
      const nextId = annotation.nextSegmentId;

      const previous = previousId === undefined
        ? undefined
        : indices.get(previousId);

      const next = nextId === undefined
        ? undefined
        : indices.get(nextId);

      if (
        (previousId !== undefined && previous === undefined) ||
        (nextId !== undefined && next === undefined)
      ) {
        return unresolved('missing-neighbor');
      }

      if (previous !== undefined && next !== undefined) {
        if (next !== previous + 1) {
          return unresolved('nonadjacent-neighbors');
        }

        const left = passage.segments[previous].textRange.end;
        const right = passage.segments[next].textRange.start;

        if (left !== right) {
          return unresolved('ambiguous-boundary');
        }

        return resolved(left, left);
      }

      if (next !== undefined) {
        if (next !== 0) {
          return unresolved('missing-boundary');
        }

        const position = passage.segments[next].textRange.start;

        return resolved(position, position);
      }

      if (previous !== undefined) {
        if (previous !== passage.segments.length - 1) {
          return unresolved('missing-boundary');
        }

        const position =
          passage.segments[previous].textRange.end;

        return resolved(position, position);
      }

      return unresolved('missing-boundary');
    },
  );
}
