import * as cheerio from 'cheerio';
import type { AnyNode, Element, Text } from 'domhandler';

import {
  classifyDomElement,
} from './inlineAnnotations.js';

import type {
  InlineAnnotation,
} from './inlineAnnotations.js';

import {
  resolveElementNamespace,
} from './xmlNamespaces.js';

/** A translatable text node, identified by its position in the original XML tree. */
export interface TranslationSegment {
  id: string;
  original: string;
  /** The element path is diagnostic only; reconstruction uses the segment ID. */
  path: string;
  /** Stable semantic passage identifier within the source document. */
  passageId: string;
  /** Original whitespace between independently addressable text nodes. */
  separatorBefore: string;
}

/** A bounded request group containing complete, independently addressable text nodes. */
export interface TranslationBlock {
  id: string;
  rawHtml: string;
  segments: TranslationSegment[];
}

/** A translated text node. The translation must be plain text, not markup. */
export interface TranslatedSegmentInput {
  id: string;
  translatedText: string;
}

/** A translation response associated with a request block. */
export interface TranslatedBlockInput {
  id: string;
  translatedHtml?: string;
  segments?: TranslatedSegmentInput[];
}

const TEXTUAL_ELEMENTS = new Set([
  'p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'li', 'blockquote',
  'dt', 'dd', 'figcaption', 'caption', 'th', 'td', 'title', 'a',
]);

const REVIEW_BOUNDARIES = new Set([
  'p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'li', 'blockquote',
  'dt', 'dd', 'figcaption', 'caption', 'th', 'td', 'title',
]);

const EXCLUDED_ELEMENTS = new Set([
  'script', 'style', 'svg', 'math', 'code', 'pre', 'textarea',
]);

function localName(name: string): string {
  return name.split(':').pop()!.toLowerCase();
}

function isElement(node: AnyNode): node is Element {
  return node.type === 'tag' || node.type === 'script' || node.type === 'style';
}

function childNodes(node: AnyNode): AnyNode[] {
  return 'children' in node ? node.children as AnyNode[] : [];
}

function isText(node: AnyNode): node is Text {
  return node.type === 'text';
}

function parseXml(source: string) {
  return cheerio.load(source, {
    xml: { xmlMode: true, decodeEntities: true, withStartIndices: false },
  });
}

/**
 * A deterministic traversal shared by extraction and reconstruction.
 * The IDs are stable for an unchanged source document, not across EPUB edits.
 */
function collectTextNodes(
  source: string,
  chapterId: string,
  annotations?: InlineAnnotation[],
): Array<{
  segment: TranslationSegment;
  node: Text;
  reviewKey: string;
  startsHeading: boolean;
}> {
  const $ = parseXml(source);
  const result: Array<{ segment: TranslationSegment; node: Text; reviewKey: string; startsHeading: boolean }> = [];
  const roots = $.root().contents().toArray() as AnyNode[];
  let previousPassage = '';
  let pendingWhitespace = '';

  const pendingAnnotations: Array<{
    element: Element;
    path: string;
    passageId: string;
    start: number;
    end: number;
    parentPath?: string;
  }> = [];

  const annotationStack: string[] = [];

  const visit = (
    node: AnyNode, path: string, inContent: boolean, excluded: boolean,
    reviewKey: string, startsHeading: boolean,
  ): void => {
    if (isText(node)) {
      if (!inContent || excluded) {
        pendingWhitespace = '';
        return;
      }

      const passageId = reviewKey || path;

      if (!node.data.trim()) {
        if (previousPassage === passageId) {
          pendingWhitespace += node.data;
        }
        return;
      }

      if (node.data.trim().length > 0) {
        const id = `${chapterId}::t${result.length}`;
        const separatorBefore =
          previousPassage === passageId ? pendingWhitespace : '';
        pendingWhitespace = '';
        previousPassage = passageId;
        result.push({
          segment: {
            id,
            original: node.data,
            path,
            passageId,
            separatorBefore,
          },
          node,
          reviewKey: reviewKey || path,
          startsHeading,
        });
      }
      return;
    }

    if (isElement(node)) {
      const name = localName(node.name);
      const nextExcluded = excluded || EXCLUDED_ELEMENTS.has(name);
      const nextContent = inContent || TEXTUAL_ELEMENTS.has(name);
      const nextReviewKey = REVIEW_BOUNDARIES.has(name) ? path : reviewKey;
      const nextHeading = REVIEW_BOUNDARIES.has(name)
        ? /^h[1-6]$/.test(name) : startsHeading;
      const shouldAnnotate =
        annotations !== undefined &&
        !excluded &&
        (inContent || name === 'a') &&
        !REVIEW_BOUNDARIES.has(name);

      const pending = shouldAnnotate
        ? {
            element: node,
            path,
            passageId: nextReviewKey,
            start: result.length,
            end: result.length,
            parentPath: annotationStack[
              annotationStack.length - 1
            ],
          }
        : undefined;

      if (pending) {
        pendingAnnotations.push(pending);
        annotationStack.push(path);
      }

      childNodes(node).forEach((child, index) => {
        visit(child, `${path}/${name}[${index}]`, nextContent, nextExcluded, nextReviewKey, nextHeading);
      });

      if (pending) {
        pending.end = result.length;
        annotationStack.pop();
      }
      return;
    }

    childNodes(node).forEach((child, index) => {
      visit(child, `${path}/node[${index}]`, inContent, excluded, reviewKey, startsHeading);
    });
  };

  roots.forEach((root, index) => visit(root, `/root[${index}]`, false, false, '', false));

  if (annotations) {
    const annotationId = (path: string) =>
      `${chapterId}::a:${path}`;

    for (const pending of pendingAnnotations) {
      const descendants = result.slice(
        pending.start,
        pending.end,
      ).map(entry => entry.segment);

      const passageIds = new Set(
        descendants.map(segment => segment.passageId),
      );

      // An annotation spanning multiple passages must not
      // be assigned to an arbitrary linguistic passage.
      const passageId = passageIds.size === 1
        ? descendants[0].passageId
        : passageIds.size === 0
          ? pending.passageId
          : '';

      const previous = result[pending.start - 1]?.segment;
      const next = result[pending.end]?.segment;

      annotations.push({
        id: annotationId(pending.path),
        tagName: pending.element.name,
        elementPath: pending.path,
        passageId,
        segmentIds: descendants.map(segment => segment.id),
        classification: classifyDomElement(pending.element),
        attributes: { ...pending.element.attribs },
        sourceText: renderSegmentPreview(descendants),
        namespaceUri: resolveElementNamespace(
          pending.element,
        ),
        previousSegmentId:
          passageId && previous?.passageId === passageId
            ? previous.id
            : undefined,
        nextSegmentId:
          passageId && next?.passageId === passageId
            ? next.id
            : undefined,
        parentAnnotationId: pending.parentPath
          ? annotationId(pending.parentPath)
          : undefined,
      });
    }
  }

  return result;
}

/** Shared plain-text rendering for source and translated passages. */
export function renderSegmentPreview(
  segments: readonly TranslationSegment[],
  translations?: Readonly<Record<string, string>>,
): string {
  let preview = '';
  let previousPassage: string | undefined;

  for (const segment of segments) {
    if (previousPassage !== undefined) {
      preview += previousPassage === segment.passageId
        ? segment.separatorBefore
        : '\n\n';
    }

    preview += translations
      ? (translations[segment.id] ?? '')
      : segment.original;

    previousPassage = segment.passageId;
  }

  return preview;
}

export class EpubProcessor {
  /**
   * Extracts structural annotations without changing the
   * original XML or its existing text-node identifiers.
   */
  public extractInlineAnnotations(
    htmlContent: string,
    chapterId: string,
  ): InlineAnnotation[] {
    if (!chapterId.trim()) {
      throw new Error('chapterId must not be empty.');
    }

    const annotations: InlineAnnotation[] = [];

    collectTextNodes(
      htmlContent,
      chapterId,
      annotations,
    );

    return annotations;
  }

  /**
   * Flattening is intentionally disabled in the fidelity-preserving pipeline.
   * Removing spans or other wrappers can destroy anchors, styles, and semantics.
   */
  public cleanAndFlattenHtml(htmlContent: string): string {
    return htmlContent;
  }

  /**
   * Groups complete semantic passages into contextual translation requests.
   * Oversized passages remain intact to preserve inline-node correspondence.
   */
  public splitIntoBlocks(
    htmlContent: string,
    chapterId: string,
    maxCharacters = 2500,
    flatten = false,
  ): TranslationBlock[] {
    if (flatten) {
      throw new Error('Flattening is not supported by the structure-preserving processor.');
    }
    if (!Number.isInteger(maxCharacters) || maxCharacters < 1) {
      throw new Error('maxCharacters must be a positive integer.');
    }
    if (!chapterId.trim()) {
      throw new Error('chapterId must not be empty.');
    }

    const entries = collectTextNodes(htmlContent, chapterId);
    const blocks: TranslationBlock[] = [];
    let current: TranslationSegment[] = [];
    let currentLength = 0;
    let currentPreview = '';

    const flush = (): void => {
      if (current.length === 0) return;
      blocks.push({
        id: `${chapterId}::b${blocks.length}`,
        // Plain-text preview only. Never use it to reconstruct XHTML.
        rawHtml: currentPreview,
        segments: current,
      });
      current = [];
      currentLength = 0;
      currentPreview = '';
    };

    // Keep all nodes of a paragraph/heading together, including inline markup.
    // An oversized semantic unit remains intact rather than splitting its DOM nodes.
    const units: Array<{ key: string; heading: boolean; segments: TranslationSegment[] }> = [];
    for (const entry of entries) {
      const last = units[units.length - 1];
      if (last && last.key === entry.reviewKey) {
        last.segments.push(entry.segment);
      } else {
        units.push({
          key: entry.reviewKey,
          heading: entry.startsHeading,
          segments: [entry.segment],
        });
      }
    }

    for (const unit of units) {
      // Inline text nodes belong to one semantic passage, not separate paragraphs.
      const preview = renderSegmentPreview(unit.segments);
      const separator = current.length ? '\n\n' : '';
      const additionalLength = separator.length + preview.length;
      if (current.length && (unit.heading || currentLength + additionalLength > maxCharacters)) {
        flush();
      }
      const actualSeparator = current.length ? '\n\n' : '';
      current.push(...unit.segments);
      currentPreview += actualSeparator + preview;
      currentLength += actualSeparator.length + preview.length;
    }
    flush();
    return blocks;
  }

  /**
   * Reconstructs the original XHTML using explicit text-node IDs.
   * Rejects unknown, duplicate, missing, or blank translations. A translation
   * is assigned as text data, so markup supplied by a provider is escaped.
   */
  public reconstructHtml(
    originalHtml: string,
    translatedBlocks: TranslatedBlockInput[],
    flatten = false,
    chapterId?: string,
  ): string {
    if (flatten) {
      throw new Error('Flattening is not supported by the structure-preserving processor.');
    }
    if (!originalHtml.trim()) return originalHtml;
    if (!chapterId?.trim()) {
      throw new Error('chapterId is required for deterministic reconstruction.');
    }

    const entries = collectTextNodes(originalHtml, chapterId);
    const expected = new Set(entries.map(entry => entry.segment.id));
    const provided = new Map<string, string>();

    for (const block of translatedBlocks) {
      if (!block.segments) {
        throw new Error(`Block ${block.id} does not contain structured segment translations.`);
      }
      for (const segment of block.segments) {
        if (!expected.has(segment.id)) {
          throw new Error(`Unknown translation segment: ${segment.id}`);
        }
        if (provided.has(segment.id)) {
          throw new Error(`Duplicate translation segment: ${segment.id}`);
        }
        if (!segment.translatedText.trim()) {
          throw new Error(`Empty translation for segment: ${segment.id}`);
        }
        provided.set(segment.id, segment.translatedText);
      }
    }

    if (provided.size !== entries.length) {
      const missing = entries.find(entry => !provided.has(entry.segment.id));
      throw new Error(`Incomplete translation: missing ${missing?.segment.id ?? 'segment'}.`);
    }

    // Reparse the original document to ensure the output is never derived from
    // a provider's potentially malformed or altered HTML markup.
    const $ = parseXml(originalHtml);
    const nodes: Text[] = [];
    const roots = $.root().contents().toArray() as AnyNode[];
    const visit = (node: AnyNode, inContent: boolean, excluded: boolean): void => {
      if (isText(node)) {
        if (inContent && !excluded && node.data.trim()) nodes.push(node);
        return;
      }
      if (isElement(node)) {
        const name = localName(node.name);
        const nextExcluded = excluded || EXCLUDED_ELEMENTS.has(name);
        const nextContent = inContent || TEXTUAL_ELEMENTS.has(name);
        childNodes(node).forEach(child => visit(child, nextContent, nextExcluded));
        return;
      }
      childNodes(node).forEach(child => visit(child, inContent, excluded));
    };
    roots.forEach(root => visit(root, false, false));
    if (nodes.length !== entries.length) {
      throw new Error('Internal XML traversal mismatch during reconstruction.');
    }
    nodes.forEach((node, index) => {
      node.data = provided.get(entries[index].segment.id)!;
    });
    return $.xml();
  }
}
