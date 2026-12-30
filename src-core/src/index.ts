// Public API for the EPUB processing core.
export { EpubProcessor, renderSegmentPreview } from './parser/epubProcessor.js';
export type {
  TranslationSegment,
  TranslationBlock,
  TranslatedSegmentInput,
  TranslatedBlockInput,
} from './parser/epubProcessor.js';

export {
  buildTranslationUnits,
} from './parser/translationUnits.js';

export type {
  TranslationUnit,
} from './parser/translationUnits.js';

export {
  DEFAULT_TRANSPORT_LIMITS,
  planTranslationBatches,
  validateTranslationResponse,
  translateUnits,
} from './translation/translationTransport.js';

export type {
  TranslationTransportSource,
  TranslationUnitResult,
  TranslationTransportLimits,
  TranslationTransport,
} from './translation/translationTransport.js';

export {
  classifyDomElement,
} from './parser/inlineAnnotations.js';

export type {
  InlineAnnotation,
} from './parser/inlineAnnotations.js';

export type {
  InlineRole,
  InlineClassification,
  ClassificationEvidence,
} from './parser/inlineClassification.js';

export {
  attemptReconstruction,
} from './reconstruction/safeReconstruction.js';

export type {
  ReconstructionRequest,
} from './reconstruction/reconstructionContract.js';

export type {
  ReconstructionResult,
  ReconstructionIssue,
  ReconstructionIssueCode,
} from './reconstruction/safeReconstruction.js';

// Contextual translation orchestration.
export {
  processContextualPassage,
} from './translation/contextualPipeline.js';

export {
  processContextualChapter,
} from './translation/contextualChapter.js';

export type {
  ContextualPassageRequest,
  ContextualDependencies,
  ContextualPassageResult,
  ContextualFailureStage,
} from './translation/contextualContract.js';

export type {
  ContextualChapterRequest,
  ContextualChapterResult,
  ContextualChapterFailureStage,
  ContextualPassageReport,
} from './translation/contextualChapter.js';

// Interchangeable alignment strategies.
export {
  deterministicAlignment,
} from './alignment/deterministicAlignment.js';

export type {
  AlignmentStrategy,
  AlignmentRequest,
  AlignmentResult,
  AlignmentDecision,
  AlignmentCandidate,
} from './alignment/alignmentContract.js';
