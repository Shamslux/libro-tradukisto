export type InlineRole =
  | 'typographic'
  | 'emphasis'
  | 'reference'
  | 'footnote-reference'
  | 'footnote-candidate'
  | 'anchor'
  | 'resource'
  | 'unknown';

export type ClassificationEvidence =
  | 'explicit'
  | 'heuristic'
  | 'undetermined';

export interface InlineElementDescriptor {
  readonly tagName: string;
  readonly attributes: Readonly<Record<string, string>>;
  readonly namespaceUri?: string;
  readonly hasText: boolean;
  readonly hasChildren: boolean;
  readonly containsSuperscript?: boolean;
}

export interface InlineClassification {
  readonly role: InlineRole;
  readonly evidence: ClassificationEvidence;
  readonly reason: string;
}

const XHTML_NAMESPACE =
  'http://www.w3.org/1999/xhtml';

const EMPHASIS_ELEMENTS = new Set([
  'b', 'strong', 'i', 'em',
]);

const RESOURCE_ELEMENTS = new Set([
  'img', 'audio', 'video', 'object',
  'embed', 'iframe', 'picture',
]);

function tokens(value: string | undefined): string[] {
  return (value ?? '')
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);
}

function classification(
  role: InlineRole,
  evidence: ClassificationEvidence,
  reason: string,
): InlineClassification {
  return { role, evidence, reason };
}

export function classifyInlineElement(
  element: InlineElementDescriptor,
): InlineClassification {
  const {
    attributes,
    namespaceUri,
    hasText,
    hasChildren,
    containsSuperscript,
  } = element;

  if (
    namespaceUri !== undefined &&
    namespaceUri !== XHTML_NAMESPACE
  ) {
    return classification(
      'unknown',
      'undetermined',
      'Foreign namespace.',
    );
  }

  const name = element.tagName
    .split(':')
    .pop()!
    .toLowerCase();

  if (
    element.tagName.includes(':') &&
    namespaceUri === undefined
  ) {
    return classification(
      'unknown',
      'undetermined',
      'Unresolved namespace prefix.',
    );
  }

  const epubTypes = tokens(attributes['epub:type']);
  const roles = tokens(attributes.role);
  const classes = tokens(attributes.class);

  if (RESOURCE_ELEMENTS.has(name)) {
    return classification(
      'resource',
      'explicit',
      'Embedded resource element.',
    );
  }

  if (name === 'a') {
    const href = attributes.href?.trim();

    if (href) {
      if (roles.includes('doc-noteref')) {
        return classification(
          'footnote-reference',
          'explicit',
          'Explicit document note reference.',
        );
      }

      if (
        epubTypes.includes('noteref') ||
        (href.includes('#') && containsSuperscript)
      ) {
        return classification(
          'footnote-candidate',
          'heuristic',
          'Possible note reference.',
        );
      }

      return classification(
        'reference',
        'explicit',
        'Hyperlink with a destination.',
      );
    }

    if (
      !hasText &&
      !hasChildren &&
      (attributes.id || attributes.name)
    ) {
      return classification(
        'anchor',
        'explicit',
        'Empty named anchor.',
      );
    }
  }

  if (EMPHASIS_ELEMENTS.has(name)) {
    return classification(
      'emphasis',
      'explicit',
      'Conventional emphasis element.',
    );
  }

  if (
    name === 'span' &&
    (
      classes.includes('smallcaps') ||
      classes.includes('small-caps')
    )
  ) {
    return classification(
      'typographic',
      'heuristic',
      'Recognizable typographic class name.',
    );
  }

  return classification(
    'unknown',
    'undetermined',
    'No sufficiently specific classification.',
  );
}
