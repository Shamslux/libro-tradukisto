import type {
  TranslationUnit,
} from '../parser/translationUnits.js';

export interface TranslationTransportSource {
  readonly id: string;
  readonly text: string;
}

export interface TranslationUnitResult {
  readonly id: string;
  readonly translatedText: string;
}

export interface TranslationTransportLimits {
  readonly maxUnits: number;
  readonly maxCharacters: number;
  readonly maxUnitCharacters: number;
}

export type TranslationTransport = (
  sources: readonly TranslationTransportSource[],
) => Promise<unknown>;

export const DEFAULT_TRANSPORT_LIMITS: TranslationTransportLimits =
  Object.freeze({
    maxUnits: 100,
    maxCharacters: 25000,
    maxUnitCharacters: 2500,
  });

function validateLimits(
  limits: TranslationTransportLimits,
): void {
  const values = [
    limits.maxUnits,
    limits.maxCharacters,
    limits.maxUnitCharacters,
  ];

  if (values.some(value =>
    !Number.isSafeInteger(value) || value < 1
  )) {
    throw new Error('Invalid translation transport limits.');
  }

  if (limits.maxUnits > 100 ||
      limits.maxCharacters > 25000 ||
      limits.maxUnitCharacters > limits.maxCharacters) {
    throw new Error('Transport limits exceed backend constraints.');
  }
}

export function planTranslationBatches(
  units: readonly TranslationUnit[],
  limits: TranslationTransportLimits = DEFAULT_TRANSPORT_LIMITS,
): TranslationTransportSource[][] {
  validateLimits(limits);

  const batches: TranslationTransportSource[][] = [];
  const seen = new Set<string>();

  let current: TranslationTransportSource[] = [];
  let characters = 0;

  for (const unit of units) {
    if (!unit.id.trim() || !unit.text.trim()) {
      throw new Error('Invalid translation unit.');
    }

    if (seen.has(unit.id)) {
      throw new Error(`Duplicate translation unit: ${unit.id}`);
    }

    seen.add(unit.id);

    const length = Array.from(unit.text).length;

    if (length !== unit.characterCount) {
      throw new Error(`Invalid character count: ${unit.id}`);
    }

    if (length > limits.maxUnitCharacters) {
      throw new Error(`Oversized translation unit: ${unit.id}`);
    }

    if (
      current.length &&
      (
        current.length >= limits.maxUnits ||
        characters + length > limits.maxCharacters
      )
    ) {
      batches.push(current);
      current = [];
      characters = 0;
    }

    current.push({
      id: unit.id,
      text: unit.text,
    });

    characters += length;
  }

  if (current.length) {
    batches.push(current);
  }

  return batches;
}

function isRecord(
  value: unknown,
): value is Record<string, unknown> {
  return typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value);
}

export function validateTranslationResponse(
  sources: readonly TranslationTransportSource[],
  response: unknown,
): TranslationUnitResult[] {
  if (
    !isRecord(response) ||
    !Array.isArray(response.translations) ||
    response.translations.length !== sources.length
  ) {
    throw new Error('Invalid translation response count.');
  }

  const expected = new Set(sources.map(source => source.id));

  if (expected.size !== sources.length) {
    throw new Error('Duplicate source identifiers.');
  }

  const results = new Map<string, string>();

  for (const entry of response.translations) {
    if (
      !isRecord(entry) ||
      typeof entry.id !== 'string' ||
      !expected.has(entry.id) ||
      results.has(entry.id) ||
      typeof entry.translatedText !== 'string' ||
      !entry.translatedText.trim()
    ) {
      throw new Error('Invalid translation response entry.');
    }

    results.set(entry.id, entry.translatedText);
  }

  return sources.map(source => {
    const translatedText = results.get(source.id);

    if (translatedText === undefined) {
      throw new Error(`Missing translation: ${source.id}`);
    }

    return {
      id: source.id,
      translatedText,
    };
  });
}

export async function translateUnits(
  units: readonly TranslationUnit[],
  transport: TranslationTransport,
  limits: TranslationTransportLimits = DEFAULT_TRANSPORT_LIMITS,
): Promise<TranslationUnitResult[]> {
  const batches = planTranslationBatches(units, limits);
  const results: TranslationUnitResult[] = [];

  for (const batch of batches) {
    const response = await transport(batch);

    results.push(
      ...validateTranslationResponse(batch, response),
    );
  }

  return results;
}
