import * as cheerio from 'cheerio';

import type {
  AnyNode,
  Element,
} from 'domhandler';

import type {
  ReconstructionRequest,
} from './reconstructionContract.js';

import {
  validateSourceAnnotationIntegrity,
} from './annotationIntegrity.js';

import {
  resolveElementNamespace,
  XHTML_NAMESPACE,
} from '../parser/xmlNamespaces.js';

const SUPPORTED_PASSAGE_ELEMENTS = new Set([
  'p',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'li',
  'blockquote',
  'dt',
  'dd',
  'figcaption',
  'caption',
  'th',
  'td',
  'title',
]);

const SUPPORTED_EMPHASIS_ELEMENTS = new Set([
  'b',
  'strong',
  'i',
  'em',
]);

function blocked(reason: string): never {
  throw new Error(
    `Source DOM coverage blocked: ${reason}`,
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
 * Resolves a path using the same child-index convention
 * as the existing deterministic source parser.
 *
 * Every child participates in indexing, including text,
 * comments and processing instructions.
 */
function resolveSourcePath(
  roots: readonly AnyNode[],
  path: string,
): AnyNode {
  const parts = path.split('/');

  if (parts.shift() !== '') {
    return blocked('Invalid source path.');
  }

  const rootPart = parts.shift();

  const rootMatch = rootPart?.match(
    /^root\[(\d+)\]$/,
  );

  if (!rootMatch) {
    return blocked('Invalid source root path.');
  }

  const rootIndex = Number(rootMatch[1]);

  if (!Number.isSafeInteger(rootIndex)) {
    return blocked('Invalid source root index.');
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
      return blocked('Invalid source path component.');
    }

    const expectedName = isElement(current)
      ? localName(current.name)
      : 'node';

    if (match[1] !== expectedName) {
      return blocked('Source path name mismatch.');
    }

    const index = Number(match[2]);

    if (!Number.isSafeInteger(index)) {
      return blocked('Invalid source child index.');
    }

    current = childNodes(current)[index];

    if (current === undefined) {
      return blocked('Source path child not found.');
    }
  }

  return current;
}

function assertSupportedNamespace(
  element: Element,
): void {
  if (
    resolveElementNamespace(element) !==
    XHTML_NAMESPACE
  ) {
    blocked(
      `Unsupported element namespace: ${element.name}.`,
    );
  }

  // Initial scope deliberately excludes prefixed element
  // names and noncanonical XHTML element casing.
  if (element.name !== localName(element.name)) {
    blocked(
      `Unsupported qualified element: ${element.name}.`,
    );
  }
}

/**
 * Verifies that the selected source passage can be
 * represented without silently discarding DOM content.
 *
 * This check is independent of target alignment quality.
 * Successful coverage does not authorize reconstruction
 * without the remaining structural and output checks.
 */
export function validateSourceDomCoverage(
  request: ReconstructionRequest,
): void {
  validateSourceAnnotationIntegrity(request);

  const {
    originalXhtml,
    alignmentRequest,
  } = request;

  const {
    passage,
    projections,
  } = alignmentRequest;

  const $ = cheerio.load(originalXhtml, {
    xml: {
      xmlMode: true,
      decodeEntities: true,
      withStartIndices: false,
    },
  });

  const roots = $.root()
    .contents()
    .toArray() as AnyNode[];

  const selected = resolveSourcePath(
    roots,
    passage.passageId,
  );

  if (!isElement(selected)) {
    return blocked(
      'Selected passage is not an element.',
    );
  }

  assertSupportedNamespace(selected);

  if (
    !SUPPORTED_PASSAGE_ELEMENTS.has(selected.name)
  ) {
    return blocked(
      `Unsupported passage element: ${selected.name}.`,
    );
  }

  // Reject passage roots inside an unsupported inline
  // wrapper or a foreign/excluded ancestor.
  let ancestor = selected.parent;

  while (ancestor !== null) {
    if (isElement(ancestor)) {
      assertSupportedNamespace(ancestor);

      if (
        ancestor.name === 'a' ||
        ancestor.name === 'code' ||
        ancestor.name === 'pre' ||
        ancestor.name === 'script' ||
        ancestor.name === 'style' ||
        ancestor.name === 'textarea'
      ) {
        return blocked(
          `Unsupported passage ancestor: ${ancestor.name}.`,
        );
      }
    }

    ancestor = ancestor.parent;
  }

  const projectionsByPath = new Map(
    projections.map(
      projection => [
        projection.annotation.elementPath,
        projection,
      ] as const,
    ),
  );

  const visitedAnnotations = new Set<string>();
  const sourceTextParts: string[] = [];

  const visit = (
    node: AnyNode,
    path: string,
    parentAnnotationId: string | undefined,
  ): void => {
    if (node.type === 'text') {
      sourceTextParts.push(node.data);
      return;
    }

    if (!isElement(node)) {
      return blocked(
        `Unsupported DOM node type: ${node.type}.`,
      );
    }

    assertSupportedNamespace(node);

    const projection = projectionsByPath.get(path);

    if (projection === undefined) {
      return blocked(
        `Unrepresented DOM element: ${node.name}.`,
      );
    }

    const annotation = projection.annotation;
    const role = annotation.classification.role;

    const supported =
      (
        SUPPORTED_EMPHASIS_ELEMENTS.has(node.name) &&
        role === 'emphasis'
      ) ||
      (
        node.name === 'span' &&
        role === 'typographic'
      );

    if (!supported) {
      return blocked(
        `Unsupported inline element: ${node.name}.`,
      );
    }

    if (
      projection.status !== 'resolved' ||
      projection.sourceRange.start >=
        projection.sourceRange.end ||
      !annotation.sourceText.trim()
    ) {
      return blocked(
        `Unrepresented inline content: ${node.name}.`,
      );
    }

    if (
      annotation.parentAnnotationId !==
      parentAnnotationId
    ) {
      return blocked(
        `Inline ancestry mismatch: ${node.name}.`,
      );
    }

    if (visitedAnnotations.has(annotation.id)) {
      return blocked(
        `Duplicate DOM annotation: ${annotation.id}.`,
      );
    }

    visitedAnnotations.add(annotation.id);

    childNodes(node).forEach((child, index) => {
      visit(
        child,
        `${path}/${localName(node.name)}[${index}]`,
        annotation.id,
      );
    });
  };

  childNodes(selected).forEach((child, index) => {
    visit(
      child,
      `${passage.passageId}/${localName(selected.name)}[${index}]`,
      undefined,
    );
  });

  if (
    visitedAnnotations.size !== projections.length
  ) {
    return blocked(
      'Incomplete DOM annotation coverage.',
    );
  }

  if (sourceTextParts.join('') !== passage.text) {
    return blocked(
      'Incomplete source text coverage.',
    );
  }
}
