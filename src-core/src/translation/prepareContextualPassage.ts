import type {
  ContextualPassageRequest,
} from './contextualContract.js';

import {
  EpubProcessor,
} from '../parser/epubProcessor.js';

import {
  buildTranslationUnits,
} from '../parser/translationUnits.js';

import type {
  TranslationUnit,
} from '../parser/translationUnits.js';

import {
  buildPassageCoordinates,
} from '../alignment/textCoordinates.js';

import type {
  PassageCoordinates,
} from '../alignment/textCoordinates.js';

import {
  projectAnnotations,
} from '../alignment/annotationProjection.js';

import type {
  AnnotationProjection,
} from '../alignment/annotationProjection.js';

import {
  validateStrictXml,
} from '../reconstruction/strictXmlValidation.js';

export interface PreparedContextualPassage {
  readonly unit: TranslationUnit;
  readonly passage: PassageCoordinates;
  readonly projections: readonly AnnotationProjection[];
}

/**
 * Prepares one complete linguistic passage from its
 * original XHTML chapter.
 *
 * Structural annotations remain separate from the
 * text submitted to a translation provider.
 *
 * This operation neither translates nor modifies XHTML.
 */
export function prepareContextualPassage(
  request: ContextualPassageRequest,
  maxUnitCharacters = 2500,
): PreparedContextualPassage {
  if (
    !Number.isSafeInteger(maxUnitCharacters) ||
    maxUnitCharacters < 1
  ) {
    throw new Error(
      'maxUnitCharacters must be a positive safe integer.',
    );
  }

  const {
    originalXhtml,
    chapterId,
    passageId,
  } = request;

  validateStrictXml(originalXhtml);

  const processor = new EpubProcessor();

  const segments = processor
    .splitIntoBlocks(originalXhtml, chapterId)
    .flatMap(block => block.segments)
    .filter(segment => segment.passageId === passageId);

  if (segments.length === 0) {
    throw new Error('Source passage not found.');
  }

  const units = buildTranslationUnits(
    segments,
    maxUnitCharacters,
  );

  if (units.length !== 1) {
    throw new Error(
      'Expected exactly one contextual translation unit.',
    );
  }

  const unit = units[0];

  const passage = buildPassageCoordinates(
    segments,
  );

  if (
    unit.passageId !== passage.passageId ||
    unit.text !== passage.text ||
    unit.characterCount !== passage.characterCount ||
    unit.segmentIds.length !== passage.segments.length ||
    unit.segmentIds.some(
      (id, index) =>
        id !== passage.segments[index].segmentId,
    )
  ) {
    throw new Error(
      'Contextual unit and passage coordinates disagree.',
    );
  }

  const annotations = processor
    .extractInlineAnnotations(originalXhtml, chapterId)
    .filter(annotation =>
      annotation.passageId === passageId,
    );

  const projections = projectAnnotations(
    passage,
    annotations,
  );

  return {
    unit,
    passage,
    projections,
  };
}
