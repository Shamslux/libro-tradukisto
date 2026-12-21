/**
 * Implements the XML 1.0 Char production.
 *
 * Supplementary Unicode characters are permitted.
 * Isolated UTF-16 surrogates are not permitted.
 */
function isValidXmlCharacter(
  codePoint: number,
): boolean {
  return (
    codePoint === 0x09 ||
    codePoint === 0x0A ||
    codePoint === 0x0D ||
    (
      codePoint >= 0x20 &&
      codePoint <= 0xD7FF
    ) ||
    (
      codePoint >= 0xE000 &&
      codePoint <= 0xFFFD
    ) ||
    (
      codePoint >= 0x10000 &&
      codePoint <= 0x10FFFF
    )
  );
}

/**
 * Serializes literal text for XML 1.0 character content.
 *
 * Escaping is applied exactly once to the input text.
 * Existing entity-like sequences remain literal text.
 *
 * Carriage returns are represented by character references
 * to avoid XML end-of-line normalization.
 *
 * This function does not serialize element names,
 * attributes, comments or processing instructions.
 */
export function serializeXmlText(
  text: string,
): string {
  const parts: string[] = [];

  let offset = 0;

  for (const character of text) {
    const codePoint = character.codePointAt(0)!;

    if (!isValidXmlCharacter(codePoint)) {
      const hexadecimal = codePoint
        .toString(16)
        .toUpperCase()
        .padStart(4, '0');

      throw new Error(
        `Invalid XML character U+${hexadecimal} ` +
        `at code-point offset ${offset}.`,
      );
    }

    switch (character) {
      case '&':
        parts.push('&amp;');
        break;

      case '<':
        parts.push('&lt;');
        break;

      case '>':
        parts.push('&gt;');
        break;

      case '\r':
        parts.push('&#xD;');
        break;

      default:
        parts.push(character);
        break;
    }

    offset += 1;
  }

  return parts.join('');
}
