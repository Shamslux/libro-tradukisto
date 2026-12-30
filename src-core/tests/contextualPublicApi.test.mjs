import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import * as api from '../dist/index.js';

function requireExport(name, expectedType) {
  assert.equal(
    typeof api[name],
    expectedType,
    `Missing contextual public export: ${name}`,
  );
}

function chapter(body) {
  return (
    '<html xmlns="http://www.w3.org/1999/xhtml">' +
    '<body>' + body + '</body></html>'
  );
}

function dependencies() {
  return {
    alignmentStrategy: api.deterministicAlignment,

    async transport(sources) {
      return {
        translations: sources.map(source => ({
          id: source.id,
          translatedText: 'Visite London.',
        })),
      };
    },
  };
}

test('LT-REG-584: exposes contextual passage processing', () => {
  requireExport('processContextualPassage', 'function');
});

test('LT-REG-585: exposes contextual chapter processing', () => {
  requireExport('processContextualChapter', 'function');
});

test('LT-REG-586: exposes the deterministic alignment strategy', () => {
  requireExport('deterministicAlignment', 'object');

  assert.equal(
    api.deterministicAlignment.id,
    'deterministic-exact-v1',
  );

  assert.equal(
    typeof api.deterministicAlignment.align,
    'function',
  );
});

test('LT-REG-587: processes a passage exclusively through the public API', async () => {
  requireExport('processContextualPassage', 'function');
  requireExport('deterministicAlignment', 'object');

  const originalXhtml = chapter(
    '<p>Visit <em>London</em>.</p>',
  );

  const chapterId = 'public-api';

  const segments = new api.EpubProcessor()
    .splitIntoBlocks(originalXhtml, chapterId)
    .flatMap(block => block.segments);

  assert.ok(segments.length > 0);

  const result = await api.processContextualPassage(
    {
      originalXhtml,
      chapterId,
      passageId: segments[0].passageId,
      sourceLanguage: 'en',
      targetLanguage: 'pt',
    },
    dependencies(),
  );

  assert.equal(result.status, 'reconstructed');

  assert.equal(
    result.xhtml,
    chapter('<p>Visite <em>London</em>.</p>'),
  );
});

test('LT-REG-588: processes a chapter exclusively through the public API', async () => {
  requireExport('processContextualChapter', 'function');
  requireExport('deterministicAlignment', 'object');

  const result = await api.processContextualChapter(
    {
      originalXhtml: chapter(
        '<p>Visit <em>London</em>.</p>',
      ),
      chapterId: 'public-api',
      sourceLanguage: 'en',
      targetLanguage: 'pt',
    },
    dependencies(),
  );

  assert.equal(result.status, 'completed');

  assert.equal(
    result.xhtml,
    chapter('<p>Visite <em>London</em>.</p>'),
  );

  assert.equal(result.passages.length, 1);

  assert.equal(
    Object.hasOwn(result.passages[0], 'xhtml'),
    false,
  );
});

test('LT-REG-589: preserves established public runtime exports', () => {
  const established = [
    'EpubProcessor',
    'renderSegmentPreview',
    'buildTranslationUnits',
    'DEFAULT_TRANSPORT_LIMITS',
    'planTranslationBatches',
    'validateTranslationResponse',
    'translateUnits',
    'classifyDomElement',
    'attemptReconstruction',
  ];

  for (const name of established) {
    assert.ok(
      Object.hasOwn(api, name),
      `Established public export removed: ${name}`,
    );
  }
});

test('LT-REG-590: keeps contextual implementation helpers internal', () => {
  const internal = [
    'validateContextualRequest',
    'prepareContextualPassage',
    'translateContextualPassage',
    'composeChapterPatches',
    'extractChapterPatch',
    'locatePassage',
    'validateStrictXml',
  ];

  for (const name of internal) {
    assert.equal(
      Object.hasOwn(api, name),
      false,
      `Internal helper exposed: ${name}`,
    );
  }
});

test('LT-REG-591: exposes contextual and alignment declaration types', () => {
  const declarations = readFileSync(
    new URL('../dist/index.d.ts', import.meta.url),
    'utf8',
  );

  const exportedTypes = new Set();

  for (const match of declarations.matchAll(
    /export\s+type\s*\{([^}]+)\}\s*from\s*['"][^'"]+['"]/g,
  )) {
    for (const entry of match[1].split(',')) {
      const name = entry.trim();

      if (name) {
        exportedTypes.add(name);
      }
    }
  }

  const expected = [
    'ContextualPassageRequest',
    'ContextualDependencies',
    'ContextualPassageResult',
    'ContextualFailureStage',
    'ContextualChapterRequest',
    'ContextualChapterResult',
    'ContextualChapterFailureStage',
    'ContextualPassageReport',
    'AlignmentStrategy',
    'AlignmentRequest',
    'AlignmentResult',
    'AlignmentDecision',
    'AlignmentCandidate',
  ];

  for (const name of expected) {
    assert.ok(
      exportedTypes.has(name),
      `Missing contextual public type: ${name}`,
    );
  }
});
