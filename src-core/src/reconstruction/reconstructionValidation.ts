import { SaxesParser } from 'saxes';
import { validateStrictXml } from './strictXmlValidation.js';
import * as cheerio from 'cheerio';

import type {
  AnyNode,
  Element,
} from 'domhandler';

import type {
  ReconstructionRequest,
} from './reconstructionContract.js';

import {
  validateSourceDomCoverage,
} from './sourceDomCoverage.js';

import {
  planReconstructionEvents,
} from './reconstructionPlanner.js';

import {
  resolveElementNamespace,
} from '../parser/xmlNamespaces.js';

import {
  serializeXmlText,
} from './xmlText.js';

interface LocatedPassage {
  readonly element: Element;
  readonly prefix: string;
  readonly suffix: string;
}

interface ObservedAnnotation {
  readonly element: Element;
  readonly parentIndex: number | undefined;
  readonly start: number;
  readonly end: number;
}

function failed(reason: string): never {
  throw new Error(
    `Reconstruction validation failed: ${reason}`,
  );
}

function isElement(node: AnyNode): node is Element {
  return (
    node.type === 'tag' ||
    node.type === 'script' ||
    node.type === 'style'
  );
}

function childNodes(node: AnyNode): AnyNode[] {
  return 'children' in node
    ? node.children as AnyNode[]
    : [];
}

function localName(name: string): string {
  return name.split(':').pop()!.toLowerCase();
}

/**
 * Locates the passage independently in each document.
 *
 * Source indices are UTF-16 offsets. Translation
 * coordinates are Unicode code-point offsets.
 */
export function locatePassage(
  document: string,
  passageId: string,
): LocatedPassage {
  const $ = cheerio.load(document, {
    xml: {
      xmlMode: true,
      decodeEntities: true,
      withStartIndices: true,
      withEndIndices: true,
    },
  });

  const parts = passageId.split('/');

  if (parts.shift() !== '') {
    return failed('Invalid passage path.');
  }

  const rootMatch = parts.shift()?.match(
    /^root\[(\d+)\]$/,
  );

  if (!rootMatch) {
    return failed('Invalid root path.');
  }

  const rootIndex = Number(rootMatch[1]);

  if (!Number.isSafeInteger(rootIndex)) {
    return failed('Invalid root index.');
  }

  let node: AnyNode | undefined =
    $.root().contents().toArray()[rootIndex];

  for (const part of parts) {
    if (node === undefined) {
      return failed('Missing passage ancestor.');
    }

    const match = part.match(
      /^([^\[\]/]+)\[(\d+)\]$/,
    );

    if (!match) {
      return failed('Invalid passage path component.');
    }

    const name = isElement(node)
      ? localName(node.name)
      : 'node';

    if (match[1] !== name) {
      return failed('Passage path mismatch.');
    }

    const index = Number(match[2]);

    if (!Number.isSafeInteger(index)) {
      return failed('Invalid child index.');
    }

    node = childNodes(node)[index];
  }

  if (node === undefined || !isElement(node)) {
    return failed('Passage element not found.');
  }

  const start = node.startIndex;
  const end = node.endIndex;

  if (
    typeof start !== 'number' ||
    typeof end !== 'number' ||
    !Number.isSafeInteger(start) ||
    !Number.isSafeInteger(end) ||
    start < 0 ||
    end <= start ||
    end >= document.length
  ) {
    return failed('Invalid passage source indices.');
  }

  const openingPrefix = `<${node.name}`;

  if (!document.startsWith(openingPrefix, start)) {
    return failed('Invalid passage opening tag.');
  }

  const boundary =
    document[start + openingPrefix.length];

  if (
    boundary === undefined ||
    !/^[ \t\r\n>]$/.test(boundary)
  ) {
    return failed('Invalid opening tag boundary.');
  }

  // Scan the opening tag without treating a quoted
  // greater-than character as the tag terminator.
  const openingPattern =
    /^<(?:[^<>"']|"[^"]*"|'[^']*')+>/;

  const opening = document
    .slice(start, end + 1)
    .match(openingPattern)?.[0];

  if (!opening || opening.endsWith('/>')) {
    return failed('Invalid passage opening tag range.');
  }

  const contentStart = start + opening.length;

  const closingStart = document.lastIndexOf('<', end);

  if (closingStart < contentStart) {
    return failed('Invalid passage closing tag range.');
  }

  const closing = document.slice(
    closingStart,
    end + 1,
  );

  const closingPrefix = `</${node.name}`;

  if (
    !closing.startsWith(closingPrefix) ||
    !/^[ \t\r\n]*>$/.test(
      closing.slice(closingPrefix.length),
    )
  ) {
    return failed('Invalid passage closing tag.');
  }

  return {
    element: node,
    prefix: document.slice(0, contentStart),
    suffix: document.slice(closingStart),
  };
}

function sameAttributes(
  left: Readonly<Record<string, string>>,
  right: Readonly<Record<string, string>>,
): boolean {
  const leftKeys = Object.keys(left);
  const rightKeys = Object.keys(right);

  if (leftKeys.length !== rightKeys.length) {
    return false;
  }

  return leftKeys.every(name =>
    Object.prototype.hasOwnProperty.call(right, name) &&
    left[name] === right[name],
  );
}

/**
 * Observes actual DOM structure and text coordinates.
 *
 * Does not use reconstruction events to generate markup.
 */
function observePassage(
  root: Element,
): {
  readonly text: string;
  readonly annotations: readonly ObservedAnnotation[];
} {
  const textParts: string[] = [];
  const annotations: ObservedAnnotation[] = [];

  let offset = 0;

  function visit(
    node: AnyNode,
    parentIndex: number | undefined,
  ): void {
    if (node.type === 'text') {
      // Reject invalid XML character data.
      serializeXmlText(node.data);

      textParts.push(node.data);
      offset += Array.from(node.data).length;

      return;
    }

    if (!isElement(node)) {
      return failed('Unexpected non-element content.');
    }

    const index = annotations.length;
    const start = offset;

    annotations.push({
      element: node,
      parentIndex,
      start,
      end: start,
    });

    for (const child of childNodes(node)) {
      visit(child, index);
    }

    annotations[index] = {
      element: node,
      parentIndex,
      start,
      end: offset,
    };
  }

  for (const child of childNodes(root)) {
    visit(child, undefined);
  }

  return {
    text: textParts.join(''),
    annotations,
  };
}

/**
 * Converts a Cheerio element location into an element-only
 * path, independent of whitespace and non-element siblings.
 */
function elementOrdinalPath(element: Element): number[] {
  const path: number[] = [];

  let current: Element = element;

  while (true) {
    const parent = current.parent;

    if (parent === null) {
      return failed('Missing element parent.');
    }

    const siblings = childNodes(parent).filter(isElement);
    const index = siblings.indexOf(current);

    if (index < 0) {
      return failed('Element missing from parent.');
    }

    path.unshift(index);

    if (!isElement(parent)) {
      if (parent.type !== 'root') {
        return failed('Unexpected element ancestor.');
      }

      break;
    }

    current = parent;
  }

  return path;
}

interface StrictObservedElement {
  readonly name: string;
  readonly namespace: string;
  readonly attributes: Readonly<Record<string, string>>;
  readonly parentIndex: number | undefined;
  readonly start: number;
  end: number;
}

interface StrictFrame {
  readonly path: readonly number[];
  nextChild: number;
  readonly inside: boolean;
  readonly observedIndex: number | undefined;
}

/**
 * Checks the selected passage against an independent,
 * namespace-aware XML interpretation.
 *
 * No normalization or rewriting of the document occurs.
 * Differences outside the selected subtree are ignored.
 */
function assertParserAgreement(
  document: string,
  root: Element,
  observation: ReturnType<typeof observePassage>,
): void {
  const expectedPath = elementOrdinalPath(root);

  const frames: StrictFrame[] = [];
  const observed: StrictObservedElement[] = [];
  const textParts: string[] = [];

  let rootOrdinal = 0;
  let selectedCount = 0;
  let offset = 0;

  const parser = new SaxesParser({
    xmlns: true,
    fragment: false,
    defaultXMLVersion: '1.0',
  });

  parser.on('error', error => {
    failed(error.message);
  });

  parser.on('opentag', tag => {
    const parent = frames[frames.length - 1];

    const ordinal = parent === undefined
      ? rootOrdinal++
      : parent.nextChild++;

    const path = [
      ...(parent?.path ?? []),
      ordinal,
    ];

    const selected =
      path.length === expectedPath.length &&
      path.every((value, index) =>
        value === expectedPath[index],
      );

    const inside = selected || parent?.inside === true;

    let observedIndex: number | undefined;

    if (inside) {
      if (selected) {
        selectedCount += 1;
      }

      const attributes: Record<string, string> =
        Object.create(null);

      for (const attribute of Object.values(tag.attributes)) {
        attributes[attribute.name] = attribute.value;
      }

      observedIndex = observed.length;

      observed.push({
        name: tag.name,
        namespace: tag.uri,
        attributes,
        parentIndex: selected
          ? undefined
          : parent?.observedIndex,
        start: offset,
        end: offset,
      });
    }

    frames.push({
      path,
      nextChild: 0,
      inside,
      observedIndex,
    });
  });

  parser.on('text', text => {
    const frame = frames[frames.length - 1];

    if (frame?.inside) {
      textParts.push(text);
      offset += Array.from(text).length;
    }
  });

  function rejectUnexpectedContent(): void {
    if (frames[frames.length - 1]?.inside) {
      failed('Unexpected XML content in selected passage.');
    }
  }

  parser.on('cdata', rejectUnexpectedContent);
  parser.on('comment', rejectUnexpectedContent);
  parser.on('processinginstruction', rejectUnexpectedContent);

  parser.on('closetag', () => {
    const frame = frames.pop();

    if (frame === undefined) {
      return failed('Unexpected XML closing event.');
    }

    if (frame.observedIndex !== undefined) {
      observed[frame.observedIndex].end = offset;
    }
  });

  parser.write(document).close();

  if (
    selectedCount !== 1 ||
    frames.length !== 0 ||
    observed.length !== observation.annotations.length + 1
  ) {
    return failed('XML parser structure disagreement.');
  }

  if (textParts.join('') !== observation.text) {
    return failed('XML parser text normalization disagreement.');
  }

  const strictRoot = observed[0];

  if (
    strictRoot.name !== root.name ||
    strictRoot.namespace !== (resolveElementNamespace(root) ?? '') ||
    !sameAttributes(strictRoot.attributes, root.attribs) ||
    strictRoot.start !== 0 ||
    strictRoot.end !== offset
  ) {
    return failed('XML parser passage root disagreement.');
  }

  for (let index = 0; index < observation.annotations.length; index += 1) {
    const expected = observation.annotations[index];
    const actual = observed[index + 1];

    const expectedParent = expected.parentIndex === undefined
      ? 0
      : expected.parentIndex + 1;

    if (
      actual.name !== expected.element.name ||
      actual.namespace !==
        (resolveElementNamespace(expected.element) ?? '') ||
      !sameAttributes(actual.attributes, expected.element.attribs) ||
      actual.parentIndex !== expectedParent ||
      actual.start !== expected.start ||
      actual.end !== expected.end
    ) {
      return failed(
        `XML parser inline disagreement at index ${index}.`,
      );
    }
  }
}


/**
 * Independently validates a reconstructed chapter against
 * its original source and approved alignment.
 *
 * No candidate markup is regenerated.
 *
 * Combines strict XML well-formedness, independent
 * parser agreement, structural and lexical validation.
 */
export function validateReconstructedChapter(
  request: ReconstructionRequest,
  candidateXhtml: string,
): void {
  try {
    validateStrictXml(request.originalXhtml);
    validateStrictXml(candidateXhtml);
    validateSourceDomCoverage(request);

    // Recheck alignment eligibility and source order.
    // The events are not used to reconstruct the candidate.
    planReconstructionEvents(request);

    const passageId =
      request.alignmentRequest.passage.passageId;

    const original = locatePassage(
      request.originalXhtml,
      passageId,
    );

    const candidate = locatePassage(
      candidateXhtml,
      passageId,
    );

    if (
      original.prefix !== candidate.prefix ||
      original.suffix !== candidate.suffix
    ) {
      return failed(
        'Content outside the passage was modified.',
      );
    }

    if (
      original.element.name !== candidate.element.name ||
      resolveElementNamespace(original.element) !==
        resolveElementNamespace(candidate.element) ||
      !sameAttributes(
        original.element.attribs,
        candidate.element.attribs,
      )
    ) {
      return failed('Passage root was modified.');
    }

    const sourceObservation = observePassage(
      original.element,
    );

    const targetObservation = observePassage(
      candidate.element,
    );

    assertParserAgreement(
      request.originalXhtml,
      original.element,
      sourceObservation,
    );

    assertParserAgreement(
      candidateXhtml,
      candidate.element,
      targetObservation,
    );

    if (
      targetObservation.text !==
      request.alignmentRequest.translatedText
    ) {
      return failed('Translated text mismatch.');
    }

    const sourceAnnotations =
      sourceObservation.annotations;

    const targetAnnotations =
      targetObservation.annotations;

    const projections =
      request.alignmentRequest.projections;

    if (
      sourceAnnotations.length !==
        targetAnnotations.length ||
      sourceAnnotations.length !== projections.length
    ) {
      return failed('Inline element count mismatch.');
    }

    const decisions = new Map(
      request.alignmentResult.decisions.map(
        decision => [
          decision.annotationId,
          decision,
        ] as const,
      ),
    );

    const matchedIds: string[] = [];
    const usedIds = new Set<string>();

    for (
      let index = 0;
      index < sourceAnnotations.length;
      index += 1
    ) {
      const source = sourceAnnotations[index];
      const target = targetAnnotations[index];

      if (
        source.element.name !== target.element.name ||
        source.parentIndex !== target.parentIndex ||
        resolveElementNamespace(source.element) !==
          resolveElementNamespace(target.element) ||
        !sameAttributes(
          source.element.attribs,
          target.element.attribs,
        )
      ) {
        return failed(
          `Inline structure mismatch at index ${index}.`,
        );
      }

      const parentId =
        source.parentIndex === undefined
          ? undefined
          : matchedIds[source.parentIndex];

      // Associate the original DOM element with its
      // authenticated source projection.
      const matches = projections.filter(projection =>
        projection.status === 'resolved' &&
        !usedIds.has(projection.annotation.id) &&
        projection.annotation.tagName ===
          source.element.name &&
        projection.annotation.parentAnnotationId ===
          parentId &&
        projection.sourceRange.start === source.start &&
        projection.sourceRange.end === source.end &&
        sameAttributes(
          projection.annotation.attributes,
          source.element.attribs,
        ),
      );

      if (matches.length !== 1) {
        return failed(
          `Source annotation correspondence mismatch at index ${index}.`,
        );
      }

      const annotationId = matches[0].annotation.id;

      matchedIds.push(annotationId);
      usedIds.add(annotationId);

      const decision = decisions.get(annotationId);

      if (
        decision === undefined ||
        decision.status !== 'matched'
      ) {
        return failed('Missing matched alignment decision.');
      }

      if (
        target.start !==
          decision.candidate.targetRange.start ||
        target.end !==
          decision.candidate.targetRange.end
      ) {
        return failed(
          `Target formatting interval mismatch: ${annotationId}.`,
        );
      }
    }
  } catch (error) {
    if (
      error instanceof Error &&
      error.message.startsWith(
        'Reconstruction validation failed:',
      )
    ) {
      throw error;
    }

    const message = error instanceof Error
      ? error.message
      : String(error);

    return failed(message);
  }
}
