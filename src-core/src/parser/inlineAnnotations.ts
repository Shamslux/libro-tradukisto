import type { AnyNode, Element } from 'domhandler';

import {
  classifyInlineElement,
} from './inlineClassification.js';

import type {
  InlineClassification,
} from './inlineClassification.js';

import {
  EPUB_NAMESPACE,
  XHTML_NAMESPACE,
  resolveElementNamespace,
  readNamespacedAttribute,
} from './xmlNamespaces.js';

export interface InlineAnnotation {
  readonly id: string;
  readonly tagName: string;
  readonly elementPath: string;
  readonly passageId: string;
  readonly segmentIds: readonly string[];
  readonly classification: InlineClassification;
  readonly attributes: Readonly<Record<string, string>>;
  readonly sourceText: string;
  readonly namespaceUri?: string;
  readonly previousSegmentId?: string;
  readonly nextSegmentId?: string;
  readonly parentAnnotationId?: string;
}

function isElement(node: AnyNode): node is Element {
  return node.type === 'tag' ||
    node.type === 'script' ||
    node.type === 'style';
}

function children(node: AnyNode): AnyNode[] {
  return 'children' in node
    ? node.children as AnyNode[]
    : [];
}

function hasText(node: AnyNode): boolean {
  if (node.type === 'text') {
    return node.data.trim().length > 0;
  }

  return children(node).some(hasText);
}

function containsSuperscript(node: AnyNode): boolean {
  for (const child of children(node)) {
    if (isElement(child)) {
      const namespace = resolveElementNamespace(child);

      if (
        child.name.split(':').pop() === 'sup' &&
        (
          namespace === XHTML_NAMESPACE ||
          (
            namespace === undefined &&
            !child.name.includes(':')
          )
        )
      ) {
        return true;
      }
    }

    if (containsSuperscript(child)) {
      return true;
    }
  }

  return false;
}

export function classifyDomElement(
  element: Element,
): InlineClassification {
  const namespaceUri = resolveElementNamespace(element);

  const attributes = { ...element.attribs };

  // Never trust a namespace prefix solely by its spelling.
  delete attributes['epub:type'];

  const epubType = readNamespacedAttribute(
    element,
    EPUB_NAMESPACE,
    'type',
  );

  if (epubType !== undefined) {
    attributes['epub:type'] = epubType;
  }

  const result = classifyInlineElement({
    tagName: element.name,
    attributes,
    namespaceUri,
    hasText: hasText(element),
    hasChildren: element.children.length > 0,
    containsSuperscript: containsSuperscript(element),
  });

  const isNoteReference =
    epubType?.trim().split(/\s+/).includes('noteref');

  // Upgrade only a namespace-verified EPUB note reference.
  if (
    result.role === 'footnote-candidate' &&
    isNoteReference
  ) {
    return {
      role: 'footnote-reference',
      evidence: 'explicit',
      reason: 'Namespace-verified EPUB note reference.',
    };
  }

  return result;
}
