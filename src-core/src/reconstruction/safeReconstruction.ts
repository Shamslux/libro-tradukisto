import type {
  ReconstructionRequest,
} from './reconstructionContract.js';

import {
  validateReconstructionRequest,
} from './reconstructionContract.js';

import {
  evaluateReconstructionEligibility,
} from '../alignment/structuralValidation.js';

import {
  validateStrictXml,
} from './strictXmlValidation.js';

import {
  reconstructChapterPassage,
} from './chapterReconstruction.js';

import {
  validateReconstructedChapter,
} from './reconstructionValidation.js';

export type ReconstructionIssueCode =
  | 'invalid-request'
  | 'invalid-source-xml'
  | 'ineligible-alignment'
  | 'reconstruction-failed'
  | 'validation-failed';

export interface ReconstructionIssue {
  readonly code: ReconstructionIssueCode;
  readonly annotationIds: readonly string[];
  readonly message: string;
}

export type ReconstructionResult =
  | {
      readonly status: 'reconstructed';
      readonly xhtml: string;
    }
  | {
      readonly status: 'blocked';
      readonly issues: readonly ReconstructionIssue[];
    };

function blocked(
  code: ReconstructionIssueCode,
  error: unknown,
): ReconstructionResult {
  const detail = error instanceof Error
    ? error.message
    : String(error);

  return {
    status: 'blocked',
    issues: [{
      code,
      annotationIds: [],
      message: detail.trim() || code,
    }],
  };
}

/**
 * Attempts to reconstruct a single semantic passage
 * without exposing unvalidated or partial XHTML.
 *
 * The original request remains unchanged.
 *
 * A blocked result is not a completed translation.
 * The caller must preserve the original chapter and
 * handle the reported issues separately.
 */
export function attemptReconstruction(
  request: ReconstructionRequest,
): ReconstructionResult {
  try {
    validateReconstructionRequest(request);
  } catch (error) {
    return blocked('invalid-request', error);
  }

  try {
    validateStrictXml(request.originalXhtml);
  } catch (error) {
    return blocked('invalid-source-xml', error);
  }

  try {
    const eligibility = evaluateReconstructionEligibility(
      request.alignmentRequest,
      request.alignmentResult,
    );

    if (eligibility.issues.length > 0) {
      return {
        status: 'blocked',
        issues: eligibility.issues.map(issue => ({
          code: 'ineligible-alignment',
          annotationIds: [...issue.annotationIds],
          message: `${issue.code}: ${issue.message}`,
        })),
      };
    }
  } catch (error) {
    return blocked('ineligible-alignment', error);
  }

  let candidate: string;

  try {
    candidate = reconstructChapterPassage(request);
  } catch (error) {
    return blocked('reconstruction-failed', error);
  }

  try {
    validateReconstructedChapter(request, candidate);
  } catch (error) {
    return blocked('validation-failed', error);
  }

  return {
    status: 'reconstructed',
    xhtml: candidate,
  };
}
