import * as cheerio from 'cheerio';

import type {
  AnyNode,
  Element,
} from 'domhandler';

import type {
  ReconstructionRequest,
} from './reconstructionContract.js';

import {
  reconstructPassageContent,
} from './passageContent.js';

interface SourceContentRange {
  readonly start: number;
  readonly end: number;
}

function blocked(reason: string): never {
  throw new Error(
    `Chapter reconstruction blocked: ${reason}`,
  );
}

function isElement(node: AnyNode): node is Element {
  return (
    node.type === 'tag' ||
    node.type === 'script' ||
    node.type === 'style'
  );
}

function localName(name: string): string {
  return name.split(':').pop()!.toLowerCase();
}

function childNodes(node: AnyNode): AnyNode[] {
  return 'children' in node
    ? node.children as AnyNode[]
    : [];
}

/**
 * Resolves the validated passage path against a DOM
 * containing source indices.
 */
function resolveIndexedPassage(
  roots: readonly AnyNode[],
  path: string,
): Element {
  const parts = path.split('/');

  if (parts.shift() !== '') {
    return blocked('Invalid source path.');
  }

  const rootMatch = parts.shift()?.match(
    /^root\[(\d+)\]$/,
  );

  if (!rootMatch) {
    return blocked('Invalid root path.');
  }

  const rootIndex = Number(rootMatch[1]);

  if (!Number.isSafeInteger(rootIndex)) {
    return blocked('Invalid root index.');
  }

  let current: AnyNode | undefined =
    roots[rootIndex];

  if (current === undefined) {
    return blocked('Source root not found.');
  }

  for (const part of parts) {
    const match = part.match(
      /^([^\[\]/]+)\[(\d+)\]$/,
    );

    if (!match) {
      return blocked('Invalid path component.');
    }

    const expectedName = isElement(current)
      ? localName(current.name)
      : 'node';

    if (match[1] !== expectedName) {
      return blocked('Source path name mismatch.');
    }

    const index = Number(match[2]);

    if (!Number.isSafeInteger(index)) {
      return blocked('Invalid child index.');
    }

    current = childNodes(current)[index];

    if (current === undefined) {
      return blocked('Source child not found.');
    }
  }

  if (!isElement(current)) {
    return blocked('Passage is not an element.');
  }

  return current;
}

/**
 * Finds the end of the original opening tag while
 * respecting quoted attribute values.
 *
 * All offsets in this module are UTF-16 string indices,
 * not translation code-point coordinates.
 */
function findOpeningTagEnd(
  source: string,
  start: number,
  limit: number,
): number {
  let quote: string | undefined;

  for (let index = start + 1; index <= limit; index += 1) {
    const character = source[index];

    if (quote !== undefined) {
      if (character === quote) {
        quote = undefined;
      }

      continue;
    }

    if (character === '"' || character === "'") {
      quote = character;
      continue;
    }

    if (character === '>') {
      return index;
    }

    if (character === '<') {
      return blocked('Invalid opening tag boundary.');
    }
  }

  return blocked('Opening tag end not found.');
}

function locateSourceContent(
  source: string,
  element: Element,
): SourceContentRange {
  const start = element.startIndex;
  const end = element.endIndex;

  if (
    typeof start !== 'number' ||
    typeof end !== 'number' ||
    !Number.isSafeInteger(start) ||
    !Number.isSafeInteger(end) ||
    start < 0 ||
    end <= start ||
    end >= source.length
  ) {
    return blocked('Invalid parser source indices.');
  }

  const openingPrefix = `<${element.name}`;

  if (!source.startsWith(openingPrefix, start)) {
    return blocked('Opening tag does not match source.');
  }

  const boundary = source[start + openingPrefix.length];

  if (
    boundary === undefined ||
    !/^[ \t\r\n/>]$/.test(boundary)
  ) {
    return blocked('Invalid opening tag name boundary.');
  }

  const openingEnd = findOpeningTagEnd(
    source,
    start,
    end,
  );

  if (
    source.slice(start, openingEnd + 1)
      .endsWith('/>')
  ) {
    return blocked('Self-closing passage.');
  }

  if (source[end] !== '>') {
    return blocked('Invalid closing tag end.');
  }

  const closingStart = source.lastIndexOf('<', end);

  if (closingStart <= openingEnd) {
    return blocked('Invalid closing tag boundary.');
  }

  const closingTag = source.slice(
    closingStart,
    end + 1,
  );

  const closingPrefix = `</${element.name}`;

  if (
    !closingTag.startsWith(closingPrefix) ||
    !/^[ \t\r\n]*>$/.test(
      closingTag.slice(closingPrefix.length),
    )
  ) {
    return blocked('Closing tag does not match source.');
  }

  return {
    start: openingEnd + 1,
    end: closingStart,
  };
}

/**
 * Replaces exactly one validated passage's inner XHTML.
 *
 * The opening and closing tags of the passage root,
 * together with all surrounding source content, are
 * preserved without document-wide serialization.
 */
export function reconstructChapterPassage(
  request: ReconstructionRequest,
): string {
  // Validates source integrity, coverage and alignment
  // before any source range is used for replacement.
  const content = reconstructPassageContent(request);

  const source = request.originalXhtml;

  const $ = cheerio.load(source, {
    xml: {
      xmlMode: true,
      decodeEntities: true,
      withStartIndices: true,
      withEndIndices: true,
    },
  });

  const element = resolveIndexedPassage(
    $.root().contents().toArray(),
    request.alignmentRequest.passage.passageId,
  );

  const range = locateSourceContent(
    source,
    element,
  );

  return (
    source.slice(0, range.start) +
    content +
    source.slice(range.end)
  );
}
