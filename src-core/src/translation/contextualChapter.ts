import type {
  ContextualDependencies,
  ContextualPassageRequest,
  ContextualPassageResult,
} from './contextualContract.js';

import {
  validateContextualRequest,
} from './contextualContract.js';

import {
  processContextualPassage,
} from './contextualPipeline.js';

import {
  EpubProcessor,
} from '../parser/epubProcessor.js';

import {
  validateStrictXml,
} from '../reconstruction/strictXmlValidation.js';

import {
  extractChapterPatch,
} from '../reconstruction/chapterPatchExtraction.js';

import {
  composeChapterPatches,
} from '../reconstruction/chapterComposition.js';

import type {
  ChapterPatch,
} from '../reconstruction/chapterComposition.js';

export type ContextualChapterRequest = Omit<
  ContextualPassageRequest,
  'passageId'
>;

export type ContextualChapterFailureStage =
  | 'preparation'
  | 'composition';

/**
 * Chapter-level passage diagnostics without retaining
 * a complete reconstructed document for each passage.
 */
export type ContextualPassageReport =
  | Omit<
      Extract<
        ContextualPassageResult,
        { readonly status: 'reconstructed' }
      >,
      'xhtml'
    >
  | Exclude<
      ContextualPassageResult,
      { readonly status: 'reconstructed' }
    >;

export type ContextualChapterResult =
  | {
      readonly status:
        | 'completed'
        | 'partial'
        | 'blocked'
        | 'empty';
      readonly chapterId: string;
      readonly xhtml: string;
      readonly passages: readonly ContextualPassageReport[];
    }
  | {
      readonly status: 'failed';
      readonly chapterId: string;
      readonly xhtml: string;
      readonly passages: readonly ContextualPassageReport[];
      readonly stage: ContextualChapterFailureStage;
      readonly message: string;
    };

function errorMessage(
  error: unknown,
  fallback: string,
): string {
  const message = error instanceof Error
    ? error.message
    : String(error);

  return message.trim() || fallback;
}

/**
 * Processes passages against one immutable source
 * chapter and composes independently validated patches.
 *
 * Individual passage failures preserve their source
 * content. Global composition failures preserve the
 * entire original chapter.
 */
export async function processContextualChapter(
  request: ContextualChapterRequest,
  dependencies: ContextualDependencies,
): Promise<ContextualChapterResult> {
  const chapterId =
    typeof request?.chapterId === 'string'
      ? request.chapterId
      : '';

  const originalXhtml =
    typeof request?.originalXhtml === 'string'
      ? request.originalXhtml
      : '';

  const passages: ContextualPassageReport[] = [];
  const patches: ChapterPatch[] = [];

  let snapshot: ContextualChapterRequest;
  let stableDependencies: ContextualDependencies;
  let passageIds: string[];

  try {
    if (
      typeof request !== 'object' ||
      request === null ||
      Array.isArray(request)
    ) {
      throw new Error('Invalid chapter request.');
    }

    snapshot = Object.freeze({
      originalXhtml,
      chapterId,
      sourceLanguage: request.sourceLanguage,
      targetLanguage: request.targetLanguage,
    });

    // Validate shared request metadata before discovering
    // passages, including for empty chapters.
    validateContextualRequest(
      {
        ...snapshot,
        passageId: 'chapter-preflight',
      },
      dependencies,
    );

    const strategy = dependencies.alignmentStrategy;

    stableDependencies = Object.freeze({
      transport: dependencies.transport,
      alignmentStrategy: Object.freeze({
        id: strategy.id,
        align: strategy.align.bind(strategy),
      }),
      limits: dependencies.limits === undefined
        ? undefined
        : Object.freeze({
            ...dependencies.limits,
          }),
    });

    validateStrictXml(snapshot.originalXhtml);

    const processor = new EpubProcessor();

    passageIds = [...new Set(
      processor
        .splitIntoBlocks(
          snapshot.originalXhtml,
          snapshot.chapterId,
        )
        .flatMap(block => block.segments)
        .map(segment => segment.passageId),
    )];
  } catch (error) {
    return {
      status: 'failed',
      chapterId,
      xhtml: originalXhtml,
      passages,
      stage: 'preparation',
      message: errorMessage(
        error,
        'Chapter preparation failed.',
      ),
    };
  }

  if (passageIds.length === 0) {
    return {
      status: 'empty',
      chapterId,
      xhtml: originalXhtml,
      passages,
    };
  }

  try {
    // Each passage is processed independently against
    // the same original document, never a modified one.
    for (const passageId of passageIds) {
      const result = await processContextualPassage(
        {
          ...snapshot,
          passageId,
        },
        stableDependencies,
      );

      if (result.status === 'reconstructed') {
        // Retain diagnostics, not the complete candidate XHTML.
        passages.push({
          status: result.status,
          passageId: result.passageId,
          translatedText: result.translatedText,
          strategyId: result.strategyId,
        });

        patches.push(
          extractChapterPatch(
            originalXhtml,
            result.xhtml,
            passageId,
          ),
        );
      } else {
        passages.push(result);
      }
    }

    if (patches.length === 0) {
      return {
        status: 'blocked',
        chapterId,
        xhtml: originalXhtml,
        passages,
      };
    }

    const xhtml = composeChapterPatches(
      originalXhtml,
      patches,
    );

    validateStrictXml(xhtml);

    return {
      status: patches.length === passageIds.length
        ? 'completed'
        : 'partial',
      chapterId,
      xhtml,
      passages,
    };
  } catch (error) {
    return {
      status: 'failed',
      chapterId,
      xhtml: originalXhtml,
      passages,
      stage: 'composition',
      message: errorMessage(
        error,
        'Chapter composition failed.',
      ),
    };
  }
}
