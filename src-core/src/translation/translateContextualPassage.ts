import type {
  ContextualPassageRequest,
  ContextualDependencies,
} from './contextualContract.js';

import {
  validateContextualRequest,
} from './contextualContract.js';

import {
  prepareContextualPassage,
} from './prepareContextualPassage.js';

import type {
  PreparedContextualPassage,
} from './prepareContextualPassage.js';

import {
  DEFAULT_TRANSPORT_LIMITS,
  planTranslationBatches,
  validateTranslationResponse,
} from './translationTransport.js';

import type {
  TranslationTransportSource,
  TranslationTransport,
} from './translationTransport.js';

import {
  assertWellFormedUnicode,
} from '../alignment/textCoordinates.js';

export type ContextualTranslationResult =
  | {
      readonly status: 'translated';
      readonly passageId: string;
      readonly prepared: PreparedContextualPassage;
      readonly translatedText: string;
    }
  | {
      readonly status: 'failed';
      readonly passageId: string;
      readonly stage: 'preparation' | 'translation';
      readonly message: string;
    };

function failure(
  passageId: string,
  stage: 'preparation' | 'translation',
  error: unknown,
): ContextualTranslationResult {
  const message =
    error instanceof Error
      ? error.message
      : String(error);

  return {
    status: 'failed',
    passageId,
    stage,
    message: message.trim() || `Contextual ${stage} failed.`,
  };
}

/**
 * Translates one complete contextual passage.
 *
 * Preparation and transport validation happen before
 * any provider invocation.
 *
 * Alignment and XHTML reconstruction are deliberately
 * deferred to subsequent pipeline stages.
 */
export async function translateContextualPassage(
  request: ContextualPassageRequest,
  dependencies: ContextualDependencies,
): Promise<ContextualTranslationResult> {
  const passageId =
    typeof request?.passageId === 'string'
      ? request.passageId
      : '';

  let prepared: PreparedContextualPassage;
  let sources: readonly TranslationTransportSource[];
  let transport: TranslationTransport;

  try {
    validateContextualRequest(request, dependencies);

    const limits =
      dependencies.limits === undefined
        ? DEFAULT_TRANSPORT_LIMITS
        : { ...dependencies.limits };

    prepared = prepareContextualPassage(
      request,
      limits.maxUnitCharacters,
    );

    const batches = planTranslationBatches(
      [prepared.unit],
      limits,
    );

    if (
      batches.length !== 1 ||
      batches[0].length !== 1
    ) {
      throw new Error(
        'Expected exactly one contextual transport source.',
      );
    }

    sources = Object.freeze(
      batches[0].map(source =>
        Object.freeze({ ...source }),
      ),
    );

    transport = dependencies.transport;
  } catch (error) {
    return failure(
      passageId,
      'preparation',
      error,
    );
  }

  try {
    const response = await transport(sources);

    const results = validateTranslationResponse(
      sources,
      response,
    );

    if (
      results.length !== 1 ||
      results[0].id !== prepared.unit.id
    ) {
      throw new Error(
        'Invalid translation response identity.',
      );
    }

    const translatedText = results[0].translatedText;

    assertWellFormedUnicode(translatedText);

    return {
      status: 'translated',
      passageId,
      prepared,
      translatedText,
    };
  } catch (error) {
    return failure(
      passageId,
      'translation',
      error,
    );
  }
}
