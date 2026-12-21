import { EpubProcessor } from '../parser/epubProcessor.js';

import {
  projectAnnotations,
} from '../alignment/annotationProjection.js';

import type {
  AnnotationProjection,
} from '../alignment/annotationProjection.js';

import type {
  ReconstructionRequest,
} from './reconstructionContract.js';

import {
  validateSourcePassageIntegrity,
} from './sourceIntegrity.js';

type SourceAnnotation = AnnotationProjection['annotation'];

function stringArraysEqual(
  left: readonly string[],
  right: readonly string[],
): boolean {
  return (
    left.length === right.length &&
    left.every((value, index) => value === right[index])
  );
}

function attributesEqual(
  left: SourceAnnotation['attributes'],
  right: SourceAnnotation['attributes'],
): boolean {
  const leftKeys = Object.keys(left);
  const rightKeys = Object.keys(right);

  if (leftKeys.length !== rightKeys.length) {
    return false;
  }

  return leftKeys.every(key =>
    Object.prototype.hasOwnProperty.call(right, key) &&
    left[key] === right[key],
  );
}

function annotationMetadataEqual(
  left: SourceAnnotation,
  right: SourceAnnotation,
): boolean {
  return (
    left.id === right.id &&
    left.tagName === right.tagName &&
    left.elementPath === right.elementPath &&
    left.passageId === right.passageId &&
    left.sourceText === right.sourceText &&
    left.namespaceUri === right.namespaceUri &&
    left.parentAnnotationId === right.parentAnnotationId &&
    left.previousSegmentId === right.previousSegmentId &&
    left.nextSegmentId === right.nextSegmentId &&
    left.classification.role === right.classification.role &&
    left.classification.evidence === right.classification.evidence &&
    left.classification.reason === right.classification.reason &&
    stringArraysEqual(left.segmentIds, right.segmentIds) &&
    attributesEqual(left.attributes, right.attributes)
  );
}

function compareProjection(
  actual: AnnotationProjection,
  expected: AnnotationProjection,
): void {
  const id = expected.annotation.id;

  if (
    !annotationMetadataEqual(
      actual.annotation,
      expected.annotation,
    )
  ) {
    throw new Error(
      `Source annotation metadata mismatch: ${id}.`,
    );
  }

  if (actual.status !== expected.status) {
    throw new Error(
      `Source annotation projection status mismatch: ${id}.`,
    );
  }

  if (
    actual.status === 'resolved' &&
    expected.status === 'resolved'
  ) {
    if (
      actual.sourceRange.start !== expected.sourceRange.start ||
      actual.sourceRange.end !== expected.sourceRange.end
    ) {
      throw new Error(
        `Source annotation range mismatch: ${id}.`,
      );
    }

    return;
  }

  if (
    actual.status === 'unresolved' &&
    expected.status === 'unresolved'
  ) {
    if (actual.reason !== expected.reason) {
      throw new Error(
        `Source annotation projection reason mismatch: ${id}.`,
      );
    }

    return;
  }

  throw new Error(
    `Unsupported source annotation projection status: ${id}.`,
  );
}

/**
 * Verifies the identity and completeness of annotation
 * projections against a fresh extraction from source XHTML.
 *
 * Source consistency does not establish structural
 * eligibility or authorize XHTML mutation.
 *
 * Projection order is not significant. Segment order,
 * annotation identity and source coordinates are significant.
 *
 * This validation covers annotations associated with the
 * selected passage by the existing extraction protocol.
 */
export function validateSourceAnnotationIntegrity(
  request: ReconstructionRequest,
): void {
  validateSourcePassageIntegrity(request);

  const {
    originalXhtml,
    chapterId,
    alignmentRequest,
  } = request;

  const {
    passage,
    projections: supplied,
  } = alignmentRequest;

  const processor = new EpubProcessor();

  const annotations = processor
    .extractInlineAnnotations(originalXhtml, chapterId)
    .filter(annotation =>
      annotation.passageId === passage.passageId,
    );

  const expected = projectAnnotations(
    passage,
    annotations,
  );

  if (supplied.length !== expected.length) {
    throw new Error('Source annotation count mismatch.');
  }

  const expectedById = new Map<
    string,
    AnnotationProjection
  >();

  for (const projection of expected) {
    const id = projection.annotation.id;

    if (expectedById.has(id)) {
      throw new Error(
        `Duplicate annotation in source extraction: ${id}.`,
      );
    }

    expectedById.set(id, projection);
  }

  const seen = new Set<string>();

  for (const projection of supplied) {
    const id = projection.annotation.id;

    if (seen.has(id)) {
      throw new Error(
        `Duplicate annotation in supplied projections: ${id}.`,
      );
    }

    seen.add(id);

    const expectedProjection = expectedById.get(id);

    if (expectedProjection === undefined) {
      throw new Error(
        `Source annotation not found: ${id}.`,
      );
    }

    compareProjection(
      projection,
      expectedProjection,
    );
  }
}
