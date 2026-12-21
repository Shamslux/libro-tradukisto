import type {
  ReconstructionRequest,
} from './reconstructionContract.js';

import type {
  InlineAnnotation,
} from '../parser/inlineAnnotations.js';

import {
  validateSourceDomCoverage,
} from './sourceDomCoverage.js';

import {
  planReconstructionEvents,
} from './reconstructionPlanner.js';

import {
  serializeXmlText,
} from './xmlText.js';

const SUPPORTED_INLINE_TAGS = new Set([
  'b',
  'strong',
  'i',
  'em',
  'span',
]);

/**
 * Conservative subset of XML qualified attribute names.
 *
 * Unsupported names are rejected rather than rewritten.
 * Namespace bindings remain the responsibility of the
 * original document and subsequent document validation.
 */
const ATTRIBUTE_NAME =
  /^[A-Za-z_][A-Za-z0-9_.-]*(?::[A-Za-z_][A-Za-z0-9_.-]*)?$/;

function serializeAttributeValue(value: string): string {
  return serializeXmlText(value)
    .replace(/"/g, '&quot;')
    .replace(/\t/g, '&#x9;')
    .replace(/\n/g, '&#xA;');
}

function serializeOpeningTag(
  annotation: InlineAnnotation,
): string {
  const tagName = annotation.tagName;

  if (!SUPPORTED_INLINE_TAGS.has(tagName)) {
    throw new Error(
      `Reconstruction blocked: unsupported tag ${tagName}.`,
    );
  }

  const parts: string[] = [`<${tagName}`];

  for (const [name, value] of Object.entries(
    annotation.attributes,
  )) {
    if (!ATTRIBUTE_NAME.test(name)) {
      throw new Error(
        `Reconstruction blocked: unsupported attribute name ${name}.`,
      );
    }

    parts.push(
      ` ${name}="${serializeAttributeValue(value)}"`,
    );
  }

  parts.push('>');

  return parts.join('');
}

/**
 * Reconstructs the inner XHTML of one validated passage.
 *
 * The translated text is treated exclusively as character
 * content. Element names and attributes originate from
 * validated source annotations, never from the translator.
 *
 * The result is a fragment, not a complete XHTML document.
 * Does not modify the request or the original chapter.
 */
export function reconstructPassageContent(
  request: ReconstructionRequest,
): string {
  validateSourceDomCoverage(request);

  const events = planReconstructionEvents(request);

  const {
    translatedText,
    projections,
  } = request.alignmentRequest;

  const annotations = new Map(
    projections.map(projection => [
      projection.annotation.id,
      projection.annotation,
    ] as const),
  );

  const characters = Array.from(translatedText);
  const parts: string[] = [];

  let cursor = 0;

  for (const event of events) {
    if (
      !Number.isSafeInteger(event.offset) ||
      event.offset < cursor ||
      event.offset > characters.length
    ) {
      throw new Error(
        'Reconstruction blocked: invalid event offset.',
      );
    }

    if (event.offset > cursor) {
      parts.push(
        serializeXmlText(
          characters.slice(cursor, event.offset).join(''),
        ),
      );
    }

    const annotation = annotations.get(event.annotationId);

    if (annotation === undefined) {
      throw new Error(
        `Reconstruction blocked: unknown annotation ${event.annotationId}.`,
      );
    }

    if (event.kind === 'open') {
      parts.push(serializeOpeningTag(annotation));
    } else {
      if (!SUPPORTED_INLINE_TAGS.has(annotation.tagName)) {
        throw new Error(
          `Reconstruction blocked: unsupported tag ${annotation.tagName}.`,
        );
      }

      parts.push(`</${annotation.tagName}>`);
    }

    cursor = event.offset;
  }

  if (cursor < characters.length) {
    parts.push(
      serializeXmlText(
        characters.slice(cursor).join(''),
      ),
    );
  }

  return parts.join('');
}
