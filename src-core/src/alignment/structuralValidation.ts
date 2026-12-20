import type {
  AlignmentRequest,
  AlignmentResult,
} from './alignmentContract.js';

import {
  validateAlignmentResult,
} from './alignmentContract.js';

import {
  assertWellFormedUnicode,
  countCodePoints,
} from './textCoordinates.js';

import type {
  TextRange,
} from './textCoordinates.js';

export type StructuralIssueCode =
  | 'unresolved-alignment'
  | 'ambiguous-alignment'
  | 'unsafe-grapheme-boundary'
  | 'missing-parent-annotation'
  | 'cyclic-annotation-hierarchy'
  | 'source-hierarchy-violation'
  | 'target-hierarchy-violation'
  | 'source-independent-overlap'
  | 'target-independent-overlap'
  | 'source-independent-anchor-interior'
  | 'target-independent-anchor-interior'
  | 'target-anchor-order-violation'
  | 'source-passage-mismatch'
  | 'source-text-mismatch'
  | 'duplicate-element-path';

export interface StructuralIssue {
  readonly code: StructuralIssueCode;
  readonly annotationIds: readonly string[];
  readonly message: string;
}

export interface StructuralValidationResult {
  readonly status: 'compatible' | 'blocked';
  readonly issues: readonly StructuralIssue[];
}

/**
 * Builds grapheme boundaries using Unicode
 * code-point coordinates rather than UTF-16 offsets.
 */
function buildGraphemeBoundaries(
  text: string,
): ReadonlySet<number> {
  const boundaries = new Set<number>([0]);

  const segmenter = new Intl.Segmenter(
    undefined,
    { granularity: 'grapheme' },
  );

  let offset = 0;

  for (const part of segmenter.segment(text)) {
    offset += countCodePoints(part.segment);
    boundaries.add(offset);
  }

  return boundaries;
}

function isGraphemeSafe(
  range: TextRange,
  boundaries: ReadonlySet<number>,
): boolean {
  return (
    boundaries.has(range.start) &&
    boundaries.has(range.end)
  );
}

/**
 * Inclusive containment of half-open ranges.
 *
 * Equal ranges are valid for nested annotations.
 * Zero-width children may occupy parent boundaries.
 */
function containsRange(
  parent: TextRange,
  child: TextRange,
): boolean {
  return (
    parent.start <= child.start &&
    child.end <= parent.end
  );
}

/**
 * Validates parent references and detects cycles.
 *
 * Traversal is iterative. Completed chains are
 * not traversed again.
 */
function validateAnnotationHierarchy(
  request: AlignmentRequest,
  result: AlignmentResult,
): StructuralIssue[] {
  const issues: StructuralIssue[] = [];

  const projections = new Map(
    request.projections.map(projection => [
      projection.annotation.id,
      projection,
    ] as const),
  );

  const decisions = new Map(
    result.decisions.map(decision => [
      decision.annotationId,
      decision,
    ] as const),
  );

  const parents = new Map<string, string>();

  for (const projection of request.projections) {
    const id = projection.annotation.id;
    const parentId =
      projection.annotation.parentAnnotationId;

    if (parentId === undefined) {
      continue;
    }

    if (!projections.has(parentId)) {
      issues.push({
        code: 'missing-parent-annotation',
        annotationIds: [id],
        message:
          `Parent annotation not found: ${parentId}`,
      });

      continue;
    }

    parents.set(id, parentId);
  }

  const completed = new Set<string>();

  for (const id of projections.keys()) {
    if (completed.has(id)) {
      continue;
    }

    const chain: string[] = [];
    const positions = new Map<string, number>();

    let current: string | undefined = id;

    while (
      current !== undefined &&
      !completed.has(current)
    ) {
      const previousPosition =
        positions.get(current);

      if (previousPosition !== undefined) {
        issues.push({
          code: 'cyclic-annotation-hierarchy',
          annotationIds:
            chain.slice(previousPosition),
          message:
            'Annotation ancestry contains a cycle.',
        });

        break;
      }

      positions.set(current, chain.length);
      chain.push(current);

      current = parents.get(current);
    }

    for (const visited of chain) {
      completed.add(visited);
    }
  }

  // Invalid parent graphs cannot establish containment.

  if (issues.length > 0) {
    return issues;
  }

  for (const [childId, parentId] of parents) {
    const child = projections.get(childId);
    const parent = projections.get(parentId);

    if (!child || !parent) {
      throw new Error(
        'Internal annotation hierarchy inconsistency.',
      );
    }

    if (
      parent.status === 'resolved' &&
      child.status === 'resolved' &&
      !containsRange(
        parent.sourceRange,
        child.sourceRange,
      )
    ) {
      issues.push({
        code: 'source-hierarchy-violation',
        annotationIds: [parentId, childId],
        message:
          'Child source range escapes its parent.',
      });
    }

    const parentDecision =
      decisions.get(parentId);

    const childDecision =
      decisions.get(childId);

    if (
      parentDecision?.status === 'matched' &&
      childDecision?.status === 'matched' &&
      !containsRange(
        parentDecision.candidate.targetRange,
        childDecision.candidate.targetRange,
      )
    ) {
      issues.push({
        code: 'target-hierarchy-violation',
        annotationIds: [parentId, childId],
        message:
          'Child target range escapes its parent.',
      });
    }
  }

  return issues;
}

/**
 * Detects positive-width intersection.
 *
 * Adjacent ranges do not overlap.
 * Zero-width annotations are validated separately.
 */
function rangesOverlap(
  first: TextRange,
  second: TextRange,
): boolean {
  return (
    Math.max(first.start, second.start) <
    Math.min(first.end, second.end)
  );
}

/**
 * Identifies a zero-width annotation range.
 */
function isZeroWidth(range: TextRange): boolean {
  return range.start === range.end;
}

/**
 * Detects a zero-width range strictly inside
 * another range. Boundary positions are allowed.
 */
function hasInteriorAnchor(
  first: TextRange,
  second: TextRange,
): boolean {
  return (
    (
      isZeroWidth(first) &&
      second.start < first.start &&
      first.start < second.end
    ) ||
    (
      isZeroWidth(second) &&
      first.start < second.start &&
      second.start < first.end
    )
  );
}

/**
 * Detects reversal of distinct source positions.
 *
 * Coincident positions are not ordered by this
 * check. Reconstruction must preserve their
 * structural identity and resolve event ordering.
 */
function hasInvertedAnchorOrder(
  firstSource: TextRange,
  secondSource: TextRange,
  firstTarget: TextRange,
  secondTarget: TextRange,
): boolean {
  if (
    !isZeroWidth(firstSource) ||
    !isZeroWidth(secondSource) ||
    !isZeroWidth(firstTarget) ||
    !isZeroWidth(secondTarget)
  ) {
    return false;
  }

  return (
    (
      firstSource.start < secondSource.start &&
      firstTarget.start > secondTarget.start
    ) ||
    (
      firstSource.start > secondSource.start &&
      firstTarget.start < secondTarget.start
    )
  );
}

/**
 * Checks intersections, zero-width positions and
 * anchor order between independent annotations.
 *
 * Called only after successful hierarchy validation.
 */
function validateIndependentOverlaps(
  request: AlignmentRequest,
  result: AlignmentResult,
): StructuralIssue[] {
  const issues: StructuralIssue[] = [];

  const parents = new Map(
    request.projections.map(projection => [
      projection.annotation.id,
      projection.annotation.parentAnnotationId,
    ] as const),
  );

  const decisions = new Map(
    result.decisions.map(decision => [
      decision.annotationId,
      decision,
    ] as const),
  );

  const ancestry = new Map<string, ReadonlySet<string>>();

  for (const id of parents.keys()) {
    const ancestors = new Set<string>();

    let current = parents.get(id);

    while (current !== undefined) {
      if (ancestors.has(current)) {
        throw new Error(
          'Unexpected cycle in validated annotation hierarchy.',
        );
      }

      ancestors.add(current);
      current = parents.get(current);
    }

    ancestry.set(id, ancestors);
  }

  const projections = request.projections;

  for (let i = 0; i < projections.length; i++) {
    const first = projections[i];

    if (!first) {
      continue;
    }

    const firstId = first.annotation.id;

    for (let j = i + 1; j < projections.length; j++) {
      const second = projections[j];

      if (!second) {
        continue;
      }

      const secondId = second.annotation.id;

      const related =
        ancestry.get(firstId)?.has(secondId) ||
        ancestry.get(secondId)?.has(firstId);

      if (related) {
        continue;
      }

      if (
        first.status === 'resolved' &&
        second.status === 'resolved' &&
        rangesOverlap(
          first.sourceRange,
          second.sourceRange,
        )
      ) {
        issues.push({
          code: 'source-independent-overlap',
          annotationIds: [firstId, secondId],
          message:
            'Independent source annotation ranges overlap.',
        });
      }

      if (
        first.status === 'resolved' &&
        second.status === 'resolved' &&
        hasInteriorAnchor(
          first.sourceRange,
          second.sourceRange,
        )
      ) {
        issues.push({
          code: 'source-independent-anchor-interior',
          annotationIds: [firstId, secondId],
          message:
            'Source anchor lies inside an independent annotation.',
        });
      }

      const firstDecision = decisions.get(firstId);
      const secondDecision = decisions.get(secondId);

      if (
        firstDecision?.status === 'matched' &&
        secondDecision?.status === 'matched' &&
        rangesOverlap(
          firstDecision.candidate.targetRange,
          secondDecision.candidate.targetRange,
        )
      ) {
        issues.push({
          code: 'target-independent-overlap',
          annotationIds: [firstId, secondId],
          message:
            'Independent target annotation ranges overlap.',
        });
      }

      if (
        firstDecision?.status === 'matched' &&
        secondDecision?.status === 'matched'
      ) {
        const firstTarget =
          firstDecision.candidate.targetRange;

        const secondTarget =
          secondDecision.candidate.targetRange;

        if (
          hasInteriorAnchor(firstTarget, secondTarget)
        ) {
          issues.push({
            code: 'target-independent-anchor-interior',
            annotationIds: [firstId, secondId],
            message:
              'Target anchor lies inside an independent annotation.',
          });
        }

        if (
          first.status === 'resolved' &&
          second.status === 'resolved' &&
          hasInvertedAnchorOrder(
            first.sourceRange,
            second.sourceRange,
            firstTarget,
            secondTarget,
          )
        ) {
          issues.push({
            code: 'target-anchor-order-violation',
            annotationIds: [firstId, secondId],
            message:
              'Independent target anchors reverse their source order.',
          });
        }
      }
    }
  }

  return issues;
}

/**
 * Validates structural compatibility without
 * modifying source annotations or translated text.
 *
 * Compatibility does not establish semantic
 * equivalence or authorize XHTML reconstruction.
 *
 * Checks protocol and source projection integrity,
 * unresolved decisions, grapheme boundaries,
 * annotation hierarchy,
 * independent range overlaps, zero-width positions
 * and relative anchor order.
 */
export function validateStructuralAlignment(
  request: AlignmentRequest,
  result: AlignmentResult,
): StructuralValidationResult {
  const source = request.passage.text;
  const target = request.translatedText;

  assertWellFormedUnicode(source);
  assertWellFormedUnicode(target);

  if (!source.trim()) {
    throw new Error('Source passage must not be empty.');
  }

  if (!target.trim()) {
    throw new Error('Translated text must not be empty.');
  }

  validateAlignmentResult(request, result);

  const sourceBoundaries =
    buildGraphemeBoundaries(source);

  const targetBoundaries =
    buildGraphemeBoundaries(target);

  const projections = new Map(
    request.projections.map(projection => [
      projection.annotation.id,
      projection,
    ] as const),
  );

  const issues: StructuralIssue[] = [];

  const sourceCharacters = Array.from(source);
  const elementPaths = new Map<string, string>();

  for (const projection of request.projections) {
    const annotation = projection.annotation;
    const id = annotation.id;

    if (annotation.passageId !== request.passage.passageId) {
      issues.push({
        code: 'source-passage-mismatch',
        annotationIds: [id],
        message:
          'Annotation belongs to a different source passage.',
      });
    }

    const previousId =
      elementPaths.get(annotation.elementPath);

    if (previousId !== undefined) {
      issues.push({
        code: 'duplicate-element-path',
        annotationIds: [previousId, id],
        message:
          'Multiple annotations identify the same XHTML element.',
      });
    } else {
      elementPaths.set(annotation.elementPath, id);
    }

    if (projection.status === 'resolved') {
      const { start, end } = projection.sourceRange;

      const projectedText = sourceCharacters
        .slice(start, end)
        .join('');

      if (projectedText !== annotation.sourceText) {
        issues.push({
          code: 'source-text-mismatch',
          annotationIds: [id],
          message:
            'Source projection does not match annotation text.',
        });
      }
    }
  }

  for (const decision of result.decisions) {
    const id = decision.annotationId;

    if (decision.status === 'unresolved') {
      issues.push({
        code: 'unresolved-alignment',
        annotationIds: [id],
        message: decision.reason,
      });

      continue;
    }

    if (decision.status === 'ambiguous') {
      issues.push({
        code: 'ambiguous-alignment',
        annotationIds: [id],
        message:
          'Multiple alignment candidates remain unresolved.',
      });

      continue;
    }

    const projection = projections.get(id);

    if (!projection || projection.status !== 'resolved') {
      throw new Error(
        'Matched decision requires a resolved source projection.',
      );
    }

    const sourceSafe = isGraphemeSafe(
      projection.sourceRange,
      sourceBoundaries,
    );

    const targetSafe = isGraphemeSafe(
      decision.candidate.targetRange,
      targetBoundaries,
    );

    if (!sourceSafe || !targetSafe) {
      const location =
        !sourceSafe && !targetSafe
          ? 'Source and target ranges'
          : !sourceSafe
            ? 'Source range'
            : 'Target range';

      issues.push({
        code: 'unsafe-grapheme-boundary',
        annotationIds: [id],
        message: `${location} split a grapheme boundary.`,
      });
    }
  }

  const hierarchyIssues =
    validateAnnotationHierarchy(request, result);

  for (const issue of hierarchyIssues) {
    issues.push(issue);
  }

  if (hierarchyIssues.length === 0) {
    const overlapIssues =
      validateIndependentOverlaps(request, result);

    for (const issue of overlapIssues) {
      issues.push(issue);
    }
  }

  return {
    status: issues.length === 0
      ? 'compatible'
      : 'blocked',
    issues,
  };
}

export type ReconstructionEligibilityIssueCode =
  | StructuralIssueCode
  | 'specialized-handling-required'
  | 'unsupported-annotation-role';

export interface ReconstructionEligibilityIssue {
  readonly code: ReconstructionEligibilityIssueCode;
  readonly annotationIds: readonly string[];
  readonly message: string;
}

export interface ReconstructionEligibilityResult {
  readonly status: 'eligible' | 'blocked';
  readonly issues: readonly ReconstructionEligibilityIssue[];
}

/**
 * Evaluates preliminary reconstruction eligibility.
 *
 * Structural compatibility is mandatory but insufficient.
 * Only explicitly supported annotation roles are accepted.
 *
 * Eligibility does not establish semantic equivalence,
 * source document completeness, or permission to modify
 * serialized XHTML.
 *
 * This function never reconstructs or modifies XHTML.
 */
export function evaluateReconstructionEligibility(
  request: AlignmentRequest,
  result: AlignmentResult,
): ReconstructionEligibilityResult {
  const structural =
    validateStructuralAlignment(request, result);

  const issues: ReconstructionEligibilityIssue[] = [
    ...structural.issues,
  ];

  for (const projection of request.projections) {
    const annotation = projection.annotation;
    const role = annotation.classification.role;

    switch (role) {
      case 'emphasis':
      case 'typographic':
        if (
          projection.status === 'resolved' &&
          isZeroWidth(projection.sourceRange)
        ) {
          issues.push({
            code: 'specialized-handling-required',
            annotationIds: [annotation.id],
            message:
              'Zero-width formatting requires specialized handling.',
          });
        }
        break;

      case 'reference':
      case 'footnote-reference':
      case 'footnote-candidate':
      case 'anchor':
      case 'resource':
        issues.push({
          code: 'specialized-handling-required',
          annotationIds: [annotation.id],
          message:
            `Annotation role requires specialized handling: ${role}`,
        });
        break;

      case 'unknown':
      default:
        issues.push({
          code: 'unsupported-annotation-role',
          annotationIds: [annotation.id],
          message:
            `Unsupported reconstruction annotation role: ${role}`,
        });
        break;
    }
  }

  return {
    status: issues.length === 0
      ? 'eligible'
      : 'blocked',
    issues,
  };
}
