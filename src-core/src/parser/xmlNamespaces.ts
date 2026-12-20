import type { AnyNode, Element } from 'domhandler';

export const XML_NAMESPACE =
  'http://www.w3.org/XML/1998/namespace';

export const XMLNS_NAMESPACE =
  'http://www.w3.org/2000/xmlns/';

export const EPUB_NAMESPACE =
  'http://www.idpf.org/2007/ops';

export const XHTML_NAMESPACE =
  'http://www.w3.org/1999/xhtml';

function isElement(node: AnyNode): node is Element {
  return node.type === 'tag' ||
    node.type === 'script' ||
    node.type === 'style';
}

export function resolveNamespacePrefix(
  element: Element,
  prefix: string,
): string | undefined {
  if (prefix === 'xml') {
    return XML_NAMESPACE;
  }

  if (prefix === 'xmlns') {
    return XMLNS_NAMESPACE;
  }

  const attribute = prefix
    ? `xmlns:${prefix}`
    : 'xmlns';

  let current: AnyNode | null = element;

  while (current) {
    if (
      isElement(current) &&
      Object.prototype.hasOwnProperty.call(
        current.attribs,
        attribute,
      )
    ) {
      return current.attribs[attribute] || undefined;
    }

    current = current.parent;
  }

  return undefined;
}

export function resolveElementNamespace(
  element: Element,
): string | undefined {
  const separator = element.name.indexOf(':');

  const prefix = separator >= 0
    ? element.name.slice(0, separator)
    : '';

  return resolveNamespacePrefix(element, prefix);
}

export function resolveAttributeNamespace(
  element: Element,
  attributeName: string,
): string | undefined {
  if (attributeName === 'xmlns') {
    return XMLNS_NAMESPACE;
  }

  const separator = attributeName.indexOf(':');

  // Default namespaces do not apply to attributes.
  if (separator < 0) {
    return undefined;
  }

  const prefix = attributeName.slice(0, separator);

  return resolveNamespacePrefix(element, prefix);
}

export function readNamespacedAttribute(
  element: Element,
  namespaceUri: string,
  localName: string,
): string | undefined {
  for (const [name, value] of Object.entries(
    element.attribs,
  )) {
    const separator = name.indexOf(':');

    const actualLocalName = separator >= 0
      ? name.slice(separator + 1)
      : name;

    if (
      actualLocalName === localName &&
      resolveAttributeNamespace(element, name) ===
        namespaceUri
    ) {
      return value;
    }
  }

  return undefined;
}
