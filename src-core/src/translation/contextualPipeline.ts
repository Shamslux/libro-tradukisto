import type {
  ContextualPassageRequest,
  ContextualDependencies,
  ContextualPassageResult,
} from './contextualContract.js';

import {
  validateContextualRequest,
} from './contextualContract.js';

import {
  translateContextualPassage,
} from './translateContextualPassage.js';

import {
  runAlignment,
} from '../alignment/alignmentContract.js';

import type {
  AlignmentRequest,
  AlignmentResult,
  AlignmentStrategy,
} from '../alignment/alignmentContract.js';

import {
  attemptReconstruction,
} from '../reconstruction/safeReconstruction.js';

function errorMessage(
  error: unknown,
  fallback: string,
): string {
  const message =
    error instanceof Error
      ? error.message
      : String(error);

  return message.trim() || fallback;
}

/**
 * Freezes an internally owned tree of plain data.
 *
 * No caller-owned objects are passed to this helper.
 */
function freezeTree<T>(value: T): T {
  if (
    value !== null &&
    typeof value === 'object' &&
    !Object.isFrozen(value)
  ) {
    for (const child of Object.values(value)) {
      freezeTree(child);
    }

    Object.freeze(value);
  }

  return value;
}

/**
 * Executes the complete contextual pipeline for one
 * passage, preserving the original XHTML unless safe
 * reconstruction succeeds.
 */
export async function processContextualPassage(
  request: ContextualPassageRequest,
  dependencies: ContextualDependencies,
): Promise<ContextualPassageResult> {
  const passageId =
    typeof request?.passageId === 'string'
      ? request.passageId
      : '';

  let snapshot: ContextualPassageRequest;
  let stableDependencies: ContextualDependencies;

  try {
    validateContextualRequest(request, dependencies);

    snapshot = Object.freeze({
      originalXhtml: request.originalXhtml,
      chapterId: request.chapterId,
      passageId: request.passageId,
      sourceLanguage: request.sourceLanguage,
      targetLanguage: request.targetLanguage,
    });

    const strategy = dependencies.alignmentStrategy;

    const stableStrategy: AlignmentStrategy =
      Object.freeze({
        id: strategy.id,
        align: strategy.align.bind(strategy),
      });

    stableDependencies = Object.freeze({
      transport: dependencies.transport,
      alignmentStrategy: stableStrategy,
      limits:
        dependencies.limits === undefined
          ? undefined
          : Object.freeze({ ...dependencies.limits }),
    });
  } catch (error) {
    return {
      status: 'failed',
      passageId,
      stage: 'preparation',
      message: errorMessage(
        error,
        'Contextual preparation failed.',
      ),
    };
  }

  const translation = await translateContextualPassage(
    snapshot,
    stableDependencies,
  );

  if (translation.status === 'failed') {
    return translation;
  }

  const {
    prepared,
    translatedText,
  } = translation;

  let alignmentRequest: AlignmentRequest;
  let alignmentResult: AlignmentResult;

  try {
    alignmentRequest = freezeTree({
      passage: prepared.passage,
      projections: prepared.projections,
      translatedText,
      sourceLanguage: snapshot.sourceLanguage,
      targetLanguage: snapshot.targetLanguage,
    });

    alignmentResult = await runAlignment(
      alignmentRequest,
      stableDependencies.alignmentStrategy,
    );
  } catch (error) {
    return {
      status: 'failed',
      passageId: snapshot.passageId,
      stage: 'alignment',
      translatedText,
      message: errorMessage(
        error,
        'Contextual alignment failed.',
      ),
    };
  }

  const reconstruction = attemptReconstruction({
    originalXhtml: snapshot.originalXhtml,
    chapterId: snapshot.chapterId,
    alignmentRequest,
    alignmentResult,
  });

  if (reconstruction.status === 'blocked') {
    return {
      status: 'needs-review',
      passageId: snapshot.passageId,
      translatedText,
      strategyId: alignmentResult.strategyId,
      issues: reconstruction.issues,
    };
  }

  return {
    status: 'reconstructed',
    passageId: snapshot.passageId,
    translatedText,
    strategyId: alignmentResult.strategyId,
    xhtml: reconstruction.xhtml,
  };
}
