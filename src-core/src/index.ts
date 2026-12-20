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
