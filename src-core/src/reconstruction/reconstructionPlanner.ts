import { EpubProcessor } from '../parser/epubProcessor.js';

import type {
  ReconstructionRequest,
} from './reconstructionContract.js';

import {
  validateSourceAnnotationIntegrity,
} from './annotationIntegrity.js';

import {
  evaluateReconstructionEligibility,
} from '../alignment/structuralValidation.js';

export interface ReconstructionEvent {
  readonly kind: 'open' | 'close';
  readonly annotationId: string;
  readonly offset: number;
}

type ParentMap = ReadonlyMap<string, string | undefined>;

type DepthMap = ReadonlyMap<string, number>;

function buildAnnotationDepths(
  parents: ParentMap,
): DepthMap {
  const depths = new Map<string, number>();

  for (const annotationId of parents.keys()) {
    if (depths.has(annotationId)) {
      continue;
    }

    const chain: string[] = [];
    const visited = new Set<string>();

    let current: string | undefined = annotationId;

    while (
      current !== undefined &&
      !depths.has(current)
    ) {
      if (!parents.has(current)) {
        throw new Error(
          `Reconstruction blocked: missing ancestor ${current}.`,
        );
      }

      if (visited.has(current)) {
        throw new Error(
          `Reconstruction blocked: cyclic ancestry at ${current}.`,
        );
      }

      visited.add(current);
      chain.push(current);

      current = parents.get(current);
    }

    let depth = -1;

    if (current !== undefined) {
      const knownDepth = depths.get(current);

      if (knownDepth === undefined) {
        throw new Error(
          'Reconstruction blocked: inconsistent ancestry depth.',
        );
      }

      depth = knownDepth;
    }

    for (
      let index = chain.length - 1;
      index >= 0;
      index -= 1
    ) {
      depth += 1;
      depths.set(chain[index], depth);
    }
  }

  return depths;
}

function compareEvents(
  left: ReconstructionEvent,
  right: ReconstructionEvent,
  depths: DepthMap,
): number {
  const offsetDifference = left.offset - right.offset;

  if (offsetDifference !== 0) {
    return offsetDifference;
  }

  if (left.kind !== right.kind) {
    return left.kind === 'close' ? -1 : 1;
  }

  const leftDepth = depths.get(left.annotationId);
  const rightDepth = depths.get(right.annotationId);

  if (
    leftDepth === undefined ||
    rightDepth === undefined
  ) {
    throw new Error(
      'Reconstruction blocked: missing event ancestry depth.',
    );
  }

  const depthDifference =
    left.kind === 'open'
      ? leftDepth - rightDepth
      : rightDepth - leftDepth;

  if (depthDifference !== 0) {
    return depthDifference;
  }

  if (left.annotationId === right.annotationId) {
    return 0;
  }

  return left.annotationId < right.annotationId
    ? -1
    : 1;
}

/**
 * Requires the planned opening sequence to preserve the
 * authentic source annotation preorder.
 *
 * Projection and decision array order are not authoritative.
 */
function validateSourceStructuralOrder(
  request: ReconstructionRequest,
  events: readonly ReconstructionEvent[],
): void {
  const processor = new EpubProcessor();

  const sourceOrder = processor
    .extractInlineAnnotations(
      request.originalXhtml,
      request.chapterId,
    )
    .filter(
      annotation =>
        annotation.passageId ===
        request.alignmentRequest.passage.passageId,
    )
    .map(annotation => annotation.id);

  const targetOrder = events
    .filter(event => event.kind === 'open')
    .map(event => event.annotationId);

  if (sourceOrder.length !== targetOrder.length) {
    throw new Error(
      'Reconstruction blocked: incomplete structural order.',
    );
  }

  for (
    let index = 0;
    index < sourceOrder.length;
    index += 1
  ) {
    if (sourceOrder[index] !== targetOrder[index]) {
      throw new Error(
        'Reconstruction blocked: structural order mismatch.',
      );
    }
  }
}

function validateEventSequence(
  events: readonly ReconstructionEvent[],
  parents: ParentMap,
): void {
  const stack: string[] = [];

  const opened = new Set<string>();
  const closed = new Set<string>();

  let previousOffset = -1;

  for (const event of events) {
    if (event.offset < previousOffset) {
      throw new Error(
        'Reconstruction blocked: non-monotonic event sequence.',
      );
    }

    previousOffset = event.offset;

    if (!parents.has(event.annotationId)) {
      throw new Error(
        `Reconstruction blocked: unknown event annotation ${event.annotationId}.`,
      );
    }

    if (event.kind === 'open') {
      if (opened.has(event.annotationId)) {
        throw new Error(
          `Reconstruction blocked: duplicate opening event ${event.annotationId}.`,
        );
      }

      const expectedParent = parents.get(
        event.annotationId,
      );

      const actualParent =
        stack[stack.length - 1];

      if (actualParent !== expectedParent) {
        throw new Error(
          `Reconstruction blocked: invalid event parent for ${event.annotationId}.`,
        );
      }

      opened.add(event.annotationId);
      stack.push(event.annotationId);

      continue;
    }

    if (
      closed.has(event.annotationId) ||
      stack[stack.length - 1] !== event.annotationId
    ) {
      throw new Error(
        `Reconstruction blocked: unmatched closing event ${event.annotationId}.`,
      );
    }

    stack.pop();
    closed.add(event.annotationId);
  }

  if (stack.length !== 0) {
    throw new Error(
      'Reconstruction blocked: unclosed annotation events.',
    );
  }

  if (
    opened.size !== parents.size ||
    closed.size !== parents.size
  ) {
    throw new Error(
      'Reconstruction blocked: incomplete event sequence.',
    );
  }
}

/**
 * Plans deterministic annotation boundary events using
 * validated target Unicode code-point coordinates.
 *
 * Simultaneous openings follow ancestor-first ordering.
 * Simultaneous closings follow descendant-first ordering.
 * Adjacent intervals close before the next interval opens.
 *
 * Planning does not mutate or serialize source XHTML.
 * Event planning alone does not authorize DOM replacement.
 */
export function planReconstructionEvents(
  request: ReconstructionRequest,
): readonly ReconstructionEvent[] {
  validateSourceAnnotationIntegrity(request);

  const {
    alignmentRequest,
    alignmentResult,
  } = request;

  const eligibility = evaluateReconstructionEligibility(
    alignmentRequest,
    alignmentResult,
  );

  if (eligibility.status !== 'eligible') {
    const codes = eligibility.issues
      .map(issue => issue.code)
      .join(', ');

    throw new Error(
      `Reconstruction blocked: ${codes}`,
    );
  }

  const parents = new Map<string, string | undefined>();

  for (const projection of alignmentRequest.projections) {
    const annotation = projection.annotation;

    parents.set(
      annotation.id,
      annotation.parentAnnotationId,
    );
  }

  const depths = buildAnnotationDepths(parents);

  const decisionsById = new Map(
    alignmentResult.decisions.map(
      decision => [
        decision.annotationId,
        decision,
      ] as const,
    ),
  );

  const events: ReconstructionEvent[] = [];

  for (const projection of alignmentRequest.projections) {
    const annotationId = projection.annotation.id;

    const decision = decisionsById.get(annotationId);

    if (
      projection.status !== 'resolved' ||
      decision === undefined ||
      decision.status !== 'matched'
    ) {
      throw new Error(
        `Reconstruction blocked: unmatched annotation ${annotationId}.`,
      );
    }

    const { start, end } = decision.candidate.targetRange;

    if (start >= end) {
      throw new Error(
        `Reconstruction blocked: empty target range for ${annotationId}.`,
      );
    }

    events.push({
      kind: 'open',
      annotationId,
      offset: start,
    });

    events.push({
      kind: 'close',
      annotationId,
      offset: end,
    });
  }

  events.sort(
    (left, right) => compareEvents(
      left,
      right,
      depths,
    ),
  );

  validateEventSequence(events, parents);

  validateSourceStructuralOrder(request, events);

  return events;
}
