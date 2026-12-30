import test from 'node:test';
import assert from 'node:assert/strict';

import {
  EpubProcessor,
} from '../dist/parser/epubProcessor.js';

import {
  translateContextualPassage,
} from '../dist/translation/translateContextualPassage.js';

function fixture(
  content = '<p>The <em>young man</em> opened the door.</p>',
) {
  const chapterId = 'contextual-translation-fixture';

  const originalXhtml =
    '<html xmlns="http://www.w3.org/1999/xhtml">' +
    '<body>' + content + '</body></html>';

  const segments = new EpubProcessor()
    .splitIntoBlocks(originalXhtml, chapterId)
    .flatMap(block => block.segments);

  const calls = [];

  const request = {
    originalXhtml,
    chapterId,
    passageId: segments[0].passageId,
    sourceLanguage: 'en',
    targetLanguage: 'pt',
  };

  const dependencies = {
    async transport(sources) {
      calls.push(sources);

      return {
        translations: sources.map(source => ({
          id: source.id,
          translatedText: 'O jovem abriu a porta.',
        })),
      };
    },
    alignmentStrategy: {
      id: 'fixture-alignment',
      align() {
        throw new Error(
          'Alignment must not run during translation.',
        );
      },
    },
  };

  return { request, dependencies, calls };
}

function assertFailure(result, stage, message) {
  assert.equal(result.status, 'failed');
  assert.equal(result.stage, stage);
  assert.match(result.message, message);
  assert.equal('xhtml' in result, false);
  assert.equal('translatedText' in result, false);
}

test('LT-REG-502: translates a complete contextual passage', async () => {
  const { request, dependencies } = fixture();

  const result = await translateContextualPassage(
    request,
    dependencies,
  );

  assert.equal(result.status, 'translated');
  assert.equal(result.passageId, request.passageId);
  assert.equal(
    result.translatedText,
    'O jovem abriu a porta.',
  );
  assert.equal('xhtml' in result, false);
});

test('LT-REG-503: sends one complete unit without structural markup', async () => {
  const { request, dependencies, calls } = fixture();

  const result = await translateContextualPassage(
    request,
    dependencies,
  );

  assert.equal(result.status, 'translated');
  assert.equal(calls.length, 1);

  assert.deepEqual(calls[0], [{
    id: result.prepared.unit.id,
    text: 'The young man opened the door.',
  }]);
});

test('LT-REG-504: retains prepared annotations for subsequent alignment', async () => {
  const { request, dependencies } = fixture();

  const result = await translateContextualPassage(
    request,
    dependencies,
  );

  assert.equal(result.status, 'translated');
  assert.equal(result.prepared.projections.length, 1);

  const projection = result.prepared.projections[0];

  assert.equal(projection.status, 'resolved');
  assert.equal(projection.annotation.tagName, 'em');
  assert.deepEqual(projection.sourceRange, {
    start: 4,
    end: 13,
  });
});

test('LT-REG-505: rejects invalid requests before transport', async () => {
  const { request, dependencies, calls } = fixture();

  const result = await translateContextualPassage(
    { ...request, targetLanguage: ' ' },
    dependencies,
  );

  assertFailure(
    result,
    'preparation',
    /Target language must not be empty/i,
  );

  assert.equal(calls.length, 0);
});

test('LT-REG-506: rejects missing passages before transport', async () => {
  const { request, dependencies, calls } = fixture();

  const result = await translateContextualPassage(
    { ...request, passageId: 'missing-passage' },
    dependencies,
  );

  assertFailure(
    result,
    'preparation',
    /Source passage not found/i,
  );

  assert.equal(calls.length, 0);
});

test('LT-REG-507: rejects malformed XHTML before transport', async () => {
  const { request, dependencies, calls } = fixture();

  const result = await translateContextualPassage(
    {
      ...request,
      originalXhtml: request.originalXhtml.replace(
        '</p>',
        '</strong>',
      ),
    },
    dependencies,
  );

  assertFailure(
    result,
    'preparation',
    /Strict XML validation failed/i,
  );

  assert.equal(calls.length, 0);
});

test('LT-REG-508: respects custom transport limits without fragmentation', async () => {
  const { request, dependencies, calls } = fixture();

  const result = await translateContextualPassage(
    request,
    {
      ...dependencies,
      limits: {
        maxUnits: 1,
        maxCharacters: 100,
        maxUnitCharacters: 5,
      },
    },
  );

  assertFailure(
    result,
    'preparation',
    /Oversized translation unit/i,
  );

  assert.equal(calls.length, 0);
});

test('LT-REG-509: rejects invalid transport limits before requests', async () => {
  const { request, dependencies, calls } = fixture();

  const result = await translateContextualPassage(
    request,
    {
      ...dependencies,
      limits: {
        maxUnits: 101,
        maxCharacters: 25000,
        maxUnitCharacters: 2500,
      },
    },
  );

  assertFailure(
    result,
    'preparation',
    /Transport limits exceed backend constraints/i,
  );

  assert.equal(calls.length, 0);
});

test('LT-REG-510: reports provider failures without automatic retries', async () => {
  const { request, dependencies } = fixture();

  let calls = 0;

  const result = await translateContextualPassage(
    request,
    {
      ...dependencies,
      async transport() {
        calls += 1;
        throw new Error('Provider unavailable.');
      },
    },
  );

  assertFailure(
    result,
    'translation',
    /Provider unavailable/i,
  );

  assert.equal(calls, 1);
});

test('LT-REG-511: rejects malformed or mismatched provider responses', async () => {
  const { request, dependencies } = fixture();

  for (const response of [
    null,
    { translations: [] },
    {
      translations: [{
        id: 'unexpected-id',
        translatedText: 'Alfa',
      }],
    },
  ]) {
    const result = await translateContextualPassage(
      request,
      {
        ...dependencies,
        async transport() {
          return response;
        },
      },
    );

    assertFailure(
      result,
      'translation',
      /Invalid translation response/i,
    );
  }
});

test('LT-REG-512: rejects blank or malformed Unicode translations', async () => {
  const { request, dependencies } = fixture();

  for (const translatedText of [
    ' \n\t',
    'Alpha\uD800',
  ]) {
    const result = await translateContextualPassage(
      request,
      {
        ...dependencies,
        async transport(sources) {
          return {
            translations: [{
              id: sources[0].id,
              translatedText,
            }],
          };
        },
      },
    );

    assertFailure(
      result,
      'translation',
      /Invalid translation response|Malformed Unicode/i,
    );
  }
});

test('LT-REG-513: preserves immutable inputs and defers alignment', async () => {
  const { request, dependencies, calls } = fixture();

  Object.freeze(request);
  Object.freeze(dependencies.alignmentStrategy);
  Object.freeze(dependencies);

  const before = JSON.stringify(request);

  const first = await translateContextualPassage(
    request,
    dependencies,
  );

  const second = await translateContextualPassage(
    request,
    dependencies,
  );

  assert.equal(first.status, 'translated');
  assert.deepEqual(first, second);
  assert.equal(JSON.stringify(request), before);
  assert.equal(calls.length, 2);
});
