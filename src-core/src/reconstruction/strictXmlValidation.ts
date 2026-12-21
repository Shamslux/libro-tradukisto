import { SaxesParser } from 'saxes';

function failed(reason: string): never {
  throw new Error(
    `Strict XML validation failed: ${reason}`,
  );
}

/**
 * Accepts only simple DOCTYPE declarations and conventional
 * SYSTEM or PUBLIC external identifiers.
 *
 * Internal subsets are deliberately unsupported.
 * External identifiers are never resolved or loaded.
 */
function validateDoctype(declaration: string): void {
  const whitespace = '[ \\t\\r\\n]';

  // Conservative ASCII subset of XML qualified names.
  const name =
    '[A-Za-z_][A-Za-z0-9_.-]*' +
    '(?::[A-Za-z_][A-Za-z0-9_.-]*)?';

  const systemLiteral =
    `(?:"[^"]*"|'[^']*')`;

  // XML PubidChar, respecting the surrounding quote.
  const publicLiteral =
    `(?:"[ \\r\\na-zA-Z0-9\\-'()+,./:=?;!*#@$_%]*"` +
    `|'[ \\r\\na-zA-Z0-9\\-()+,./:=?;!*#@$_%]*')`;

  const externalIdentifier =
    `(?:SYSTEM${whitespace}+${systemLiteral}` +
    `|PUBLIC${whitespace}+${publicLiteral}` +
    `${whitespace}+${systemLiteral})`;

  const pattern = new RegExp(
    `^${whitespace}*${name}` +
    `(?:${whitespace}+${externalIdentifier})?` +
    `${whitespace}*$`,
  );

  if (!pattern.test(declaration)) {
    return failed(
      'Unsupported or malformed DOCTYPE declaration.',
    );
  }
}

/**
 * Validates an XML 1.0 document using a namespace-aware
 * strict parser and a conservative DTD policy.
 *
 * No external resources are fetched. No custom entities
 * are registered or expanded.
 *
 * This validates XML well-formedness, not XHTML schemas,
 * EPUB conformance or semantic reconstruction correctness.
 */
export function validateStrictXml(
  document: string,
): void {
  try {
    if (document.trim().length === 0) {
      return failed('Empty XML document.');
    }

    const parser = new SaxesParser({
      xmlns: true,
      fragment: false,
      defaultXMLVersion: '1.0',
    });

    parser.on('error', error => {
      failed(error.message);
    });

    parser.on('xmldecl', declaration => {
      if (declaration.version !== '1.0') {
        failed('Only XML 1.0 is supported.');
      }
    });

    parser.on('doctype', declaration => {
      validateDoctype(declaration);
    });

    parser.write(document).close();
  } catch (error) {
    if (
      error instanceof Error &&
      error.message.startsWith(
        'Strict XML validation failed:',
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
