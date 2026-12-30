import test from 'node:test';
import assert from 'node:assert/strict';

import {
  EpubProcessor,
} from '../dist/parser/epubProcessor.js';

import {
  processContextualPassage,
} from '../dist/translation/contextualPipeline.js';

const prefix =
  '<html xmlns="http://www.w3.org/1999/xhtml"><body>';

const suffix = '</body></html>';

function fixture(content, translatedText) {
  const chapterId = 'contextual-pipeline-fixture';
  const originalXhtml = prefix + content + suffix;

  const segments = new EpubProcessor()
    .splitIntoBlocks(originalXhtml, chapterId)
    .flatMap(block => block.segments);

  const calls = {
    transport: 0,
    alignment: 0,
  };

  const request = {
    originalXhtml,
    chapterId,
    passageId: segments[0].passageId,
    sourceLanguage: 'en',
    targetLanguage: 'pt',
  };

  const dependencies = {
    async transport(sources) {
      calls.transport += 1;

      return {
        translations: sources.map(source => ({
          id: source.id,
          translatedText,
        })),
      };
    },

    alignmentStrategy: {
      id: 'fixture-alignment',

      align(input) {
        calls.alignment += 1;

        return {
          strategyId: 'fixture-alignment',

          decisions: input.projections.map(projection => ({
            status: 'unresolved',
            annotationId: projection.annotation.id,
            reason: 'No verified target correspondence.',
          })),
        };
      },
    },
  };

  return { request, dependencies, calls };
}

function useRanges(dependencies, ranges) {
  return {
    ...dependencies,

    alignmentStrategy: {
      id: 'fixture-ranges',

      align(input) {
        return {
          strategyId: 'fixture-ranges',

          decisions: input.projections.map(
            (projection, index) => ({
              status: 'matched',
              annotationId: projection.annotation.id,
              candidate: {
                targetRange: {
                  start: ranges[index][0],
                  end: ranges[index][1],
                },
                evidence: 'Explicit fixture correspondence.',
              },
            }),
          ),
        };
      },
    },
  };
}

function assertReview(result, translatedText) {
  assert.equal(result.status, 'needs-review');
  assert.equal(result.translatedText, translatedText);
  assert.ok(result.issues.length > 0);
  assert.equal('xhtml' in result, false);
}

function assertFailure(result, stage) {
  assert.equal(result.status, 'failed');
  assert.equal(result.stage, stage);
  assert.ok(result.message.trim());
  assert.equal('xhtml' in result, false);
}

test('LT-REG-514: reconstructs a plain contextual passage', async () => {
  const { request, dependencies, calls } =
    fixture('<p>Alpha</p>', 'Alfa');

  const result = await processContextualPassage(
    request,
    dependencies,
  );

  assert.equal(result.status, 'reconstructed');
  assert.equal(result.passageId, request.passageId);
  assert.equal(result.translatedText, 'Alfa');
  assert.equal(result.strategyId, 'fixture-alignment');
  assert.equal(result.xhtml, prefix + '<p>Alfa</p>' + suffix);

  assert.equal(calls.transport, 1);
  assert.equal(calls.alignment, 1);
});

test('LT-REG-515: reconstructs translated emphasis', async () => {
  const { request, dependencies } = fixture(
    '<p>The <em>young man</em> opened the door.</p>',
    'O jovem abriu a porta.',
  );

  const result = await processContextualPassage(
    request,
    useRanges(dependencies, [[2, 7]]),
  );

  assert.equal(result.status, 'reconstructed');

  assert.equal(
    result.xhtml,
    prefix +
      '<p>O <em>jovem</em> abriu a porta.</p>' +
      suffix,
  );
});

test('LT-REG-516: preserves nested emphasis', async () => {
  const { request, dependencies } = fixture(
    '<p><strong>Alpha <em>beta</em></strong>.</p>',
    'Alfa beta.',
  );

  const result = await processContextualPassage(
    request,
    useRanges(dependencies, [[0, 9], [5, 9]]),
  );

  assert.equal(result.status, 'reconstructed');

  assert.equal(
    result.xhtml,
    prefix +
      '<p><strong>Alfa <em>beta</em></strong>.</p>' +
      suffix,
  );
});

test('LT-REG-517: preserves unrelated chapter content', async () => {
  const remainder =
    '<p id="untouched">Original &amp; text.</p>' +
    '<img src="cover.jpg" alt="Cover"/>';

  const { request, dependencies } = fixture(
    '<p>Alpha</p>' + remainder,
    'Alfa',
  );

  const result = await processContextualPassage(
    request,
    dependencies,
  );

  assert.equal(result.status, 'reconstructed');

  assert.equal(
    result.xhtml,
    prefix + '<p>Alfa</p>' + remainder + suffix,
  );
});

test('LT-REG-518: retains translations when alignment is unresolved', async () => {
  const { request, dependencies } = fixture(
    '<p><em>Alpha</em></p>',
    'Alfa',
  );

  const result = await processContextualPassage(
    request,
    dependencies,
  );

  assertReview(result, 'Alfa');

  assert.equal(result.strategyId, 'fixture-alignment');

  assert.ok(
    result.issues.some(
      issue => issue.code === 'ineligible-alignment',
    ),
  );
});

test('LT-REG-519: blocks unsupported reference reconstruction', async () => {
  const { request, dependencies } = fixture(
    '<p>Read <a href="notes.xhtml">this</a>.</p>',
    'Leia isto.',
  );

  const result = await processContextualPassage(
    request,
    useRanges(dependencies, [[5, 9]]),
  );

  assertReview(result, 'Leia isto.');
});

test('LT-REG-520: rejects invalid alignment protocol results', async () => {
  const { request, dependencies } = fixture(
    '<p><em>Alpha</em></p>',
    'Alfa',
  );

  const result = await processContextualPassage(
    request,
    {
      ...dependencies,
      alignmentStrategy: {
        id: 'invalid-strategy',
        align() {
          return {
            strategyId: 'invalid-strategy',
            decisions: [],
          };
        },
      },
    },
  );

  assertFailure(result, 'alignment');
  assert.equal(result.translatedText, 'Alfa');
});

test('LT-REG-521: preserves translation after asynchronous alignment failure', async () => {
  const { request, dependencies } = fixture(
    '<p><em>Alpha</em></p>',
    'Alfa',
  );

  const result = await processContextualPassage(
    request,
    {
      ...dependencies,
      alignmentStrategy: {
        id: 'failing-strategy',
        async align() {
          throw new Error('Alignment unavailable.');
        },
      },
    },
  );

  assertFailure(result, 'alignment');
  assert.match(result.message, /Alignment unavailable/i);
  assert.equal(result.translatedText, 'Alfa');
});

test('LT-REG-522: stops before alignment when translation fails', async () => {
  const { request, dependencies, calls } =
    fixture('<p>Alpha</p>', 'Alfa');

  const result = await processContextualPassage(
    request,
    {
      ...dependencies,
      async transport() {
        throw new Error('Provider unavailable.');
      },
    },
  );

  assertFailure(result, 'translation');
  assert.equal(calls.alignment, 0);
});

test('LT-REG-523: stops before external operations when preparation fails', async () => {
  const { request, dependencies, calls } =
    fixture('<p>Alpha</p>', 'Alfa');

  const result = await processContextualPassage(
    { ...request, passageId: 'missing-passage' },
    dependencies,
  );

  assertFailure(result, 'preparation');
  assert.equal(calls.transport, 0);
  assert.equal(calls.alignment, 0);
});

test('LT-REG-524: passes language metadata to alignment', async () => {
  const { request, dependencies } =
    fixture('<p>Alpha</p>', 'Alfa');

  let observed;

  const result = await processContextualPassage(
    request,
    {
      ...dependencies,
      alignmentStrategy: {
        id: 'language-observer',

        async align(input) {
          observed = input;

          return {
            strategyId: 'language-observer',
            decisions: [],
          };
        },
      },
    },
  );

  assert.equal(result.status, 'reconstructed');
  assert.equal(observed.sourceLanguage, 'en');
  assert.equal(observed.targetLanguage, 'pt');
  assert.equal(observed.passage.text, 'Alpha');
  assert.equal(observed.translatedText, 'Alfa');
});

test('LT-REG-525: preserves immutable inputs and deterministic output', async () => {
  const { request, dependencies } =
    fixture('<p>Alpha</p>', 'Alfa');

  Object.freeze(request);
  Object.freeze(dependencies.alignmentStrategy);
  Object.freeze(dependencies);

  const before = JSON.stringify(request);

  const first = await processContextualPassage(
    request,
    dependencies,
  );

  const second = await processContextualPassage(
    request,
    dependencies,
  );

  assert.equal(first.status, 'reconstructed');
  assert.deepEqual(first, second);
  assert.equal(JSON.stringify(request), before);
});
