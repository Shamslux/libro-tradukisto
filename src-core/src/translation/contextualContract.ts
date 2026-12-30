import type {
  AlignmentStrategy,
} from '../alignment/alignmentContract.js';

import {
  assertWellFormedUnicode,
} from '../alignment/textCoordinates.js';

import type {
  TranslationTransport,
  TranslationTransportLimits,
} from './translationTransport.js';

import type {
  ReconstructionIssue,
} from '../reconstruction/safeReconstruction.js';

export interface ContextualPassageRequest {
  readonly originalXhtml: string;
  readonly chapterId: string;
  readonly passageId: string;
  readonly sourceLanguage?: string;
  readonly targetLanguage: string;
}

export interface ContextualDependencies {
  readonly transport: TranslationTransport;
  readonly alignmentStrategy: AlignmentStrategy;
  readonly limits?: TranslationTransportLimits;
}

export type ContextualFailureStage =
  | 'preparation'
  | 'translation'
  | 'alignment';

export type ContextualPassageResult =
  | {
      readonly status: 'reconstructed';
      readonly passageId: string;
      readonly translatedText: string;
      readonly strategyId: string;
      readonly xhtml: string;
    }
  | {
      readonly status: 'needs-review';
      readonly passageId: string;
      readonly translatedText: string;
      readonly strategyId: string;
      readonly issues: readonly ReconstructionIssue[];
    }
  | {
      readonly status: 'failed';
      readonly passageId: string;
      readonly stage: ContextualFailureStage;
      readonly message: string;
      readonly translatedText?: string;
    };

function requireNonBlank(
  value: unknown,
  label: string,
): asserts value is string {
  if (typeof value !== 'string' || !value.trim()) {
    throw new Error(`${label} must not be empty.`);
  }

  assertWellFormedUnicode(value);
}

export function validateContextualRequest(
  request: ContextualPassageRequest,
  dependencies: ContextualDependencies,
): void {
  if (
    typeof request !== 'object' ||
    request === null ||
    Array.isArray(request)
  ) {
    throw new Error('Invalid contextual request.');
  }

  requireNonBlank(
    request.originalXhtml,
    'Original XHTML',
  );

  requireNonBlank(
    request.chapterId,
    'Chapter ID',
  );

  requireNonBlank(
    request.passageId,
    'Passage ID',
  );

  requireNonBlank(
    request.targetLanguage,
    'Target language',
  );

  if (request.sourceLanguage !== undefined) {
    requireNonBlank(
      request.sourceLanguage,
      'Source language',
    );
  }

  if (
    typeof dependencies !== 'object' ||
    dependencies === null ||
    Array.isArray(dependencies) ||
    typeof dependencies.transport !== 'function'
  ) {
    throw new Error('Invalid translation transport.');
  }

  const strategy = dependencies.alignmentStrategy;

  if (
    typeof strategy !== 'object' ||
    strategy === null ||
    Array.isArray(strategy) ||
    typeof strategy.id !== 'string' ||
    !strategy.id.trim() ||
    typeof strategy.align !== 'function'
  ) {
    throw new Error('Invalid alignment strategy.');
  }

  assertWellFormedUnicode(strategy.id);
}
