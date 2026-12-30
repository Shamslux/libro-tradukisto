import test from 'node:test';
import assert from 'node:assert/strict';

import {
  processContextualChapter,
} from '../dist/translation/contextualChapter.js';

function chapter(body) {
  return (
    '<html xmlns="http://www.w3.org/1999/xhtml">' +
    '<body>' + body + '</body></html>'
  );
}

function request(body) {
  return {
    originalXhtml: chapter(body),
    chapterId: 'chapter',
    sourceLanguage: 'en',
    targetLanguage: 'pt',
  };
}

function dependencies(translations = {}) {
  const calls = {
    transport: [],
    alignment: [],
  };

  const deps = {
    async transport(sources) {
      calls.transport.push(
        sources.map(source => source.text),
      );

      return {
        translations: sources.map(source => {
          const value = Object.hasOwn(
            translations,
            source.text,
          )
            ? translations[source.text]
            : source.text;

          if (value instanceof Error) {
            throw value;
          }

          return {
            id: source.id,
            translatedText: value,
          };
        }),
      };
    },

    alignmentStrategy: {
      id: 'chapter-test-v1',

      align(input) {
        calls.alignment.push(input);

        return {
          strategyId: 'chapter-test-v1',
          decisions: input.projections.map(projection => ({
            annotationId: projection.annotation.id,
            status: 'unresolved',
            reason: 'Test annotation requires review.',
          })),
        };
      },
    },
  };

  return { deps, calls };
}

test('LT-REG-556: reconstructs a complete single-passage chapter', async () => {
  const { deps, calls } = dependencies({
    Alpha: 'Alfa',
  });

  const result = await processContextualChapter(
    request('<p>Alpha</p>'),
    deps,
  );

  assert.equal(result.status, 'completed');
  assert.equal(result.chapterId, 'chapter');
  assert.equal(result.xhtml, chapter('<p>Alfa</p>'));
  assert.equal(result.passages.length, 1);
  assert.equal(result.passages[0].status, 'reconstructed');
  assert.equal(calls.transport.length, 1);
  assert.equal(calls.alignment.length, 1);
});

test('LT-REG-557: composes multiple length-changing passages', async () => {
  const { deps, calls } = dependencies({
    Alpha: 'Primeiro',
    Beta: 'B',
    Gamma: 'Terceiro',
  });

  const result = await processContextualChapter(
    request('<p>Alpha</p><p>Beta</p><p>Gamma</p>'),
    deps,
  );

  assert.equal(result.status, 'completed');

  assert.equal(
    result.xhtml,
    chapter('<p>Primeiro</p><p>B</p><p>Terceiro</p>'),
  );

  assert.equal(result.passages.length, 3);

  assert.deepEqual(
    calls.transport,
    [['Alpha'], ['Beta'], ['Gamma']],
  );
});

test('LT-REG-558: distinguishes repeated source passages', async () => {
  const { deps, calls } = dependencies();

  let sequence = 0;

  deps.transport = async sources => {
    calls.transport.push(
      sources.map(source => source.text),
    );

    sequence += 1;

    return {
      translations: sources.map(source => ({
        id: source.id,
        translatedText: `Passage ${sequence}`,
      })),
    };
  };

  const result = await processContextualChapter(
    request('<p>Alpha</p><p>Alpha</p>'),
    deps,
  );

  assert.equal(result.status, 'completed');

  assert.equal(
    result.xhtml,
    chapter('<p>Passage 1</p><p>Passage 2</p>'),
  );

  assert.notEqual(
    result.passages[0].passageId,
    result.passages[1].passageId,
  );
});

test('LT-REG-559: preserves passages requiring review', async () => {
  const { deps } = dependencies({
    Alpha: 'Alfa',
    Beta: 'Segundo',
    Gamma: 'Terceiro',
  });

  const result = await processContextualChapter(
    request('<p>Alpha</p><p><em>Beta</em></p><p>Gamma</p>'),
    deps,
  );

  assert.equal(result.status, 'partial');

  assert.equal(
    result.xhtml,
    chapter('<p>Alfa</p><p><em>Beta</em></p><p>Terceiro</p>'),
  );

  assert.deepEqual(
    result.passages.map(passage => passage.status),
    ['reconstructed', 'needs-review', 'reconstructed'],
  );

  assert.equal(
    result.passages[1].translatedText,
    'Segundo',
  );
});

test('LT-REG-560: preserves failed passages and continues processing', async () => {
  const { deps, calls } = dependencies({
    Alpha: 'Alfa',
    Beta: new Error('Provider unavailable.'),
    Gamma: 'Terceiro',
  });

  const result = await processContextualChapter(
    request('<p>Alpha</p><p>Beta</p><p>Gamma</p>'),
    deps,
  );

  assert.equal(result.status, 'partial');

  assert.equal(
    result.xhtml,
    chapter('<p>Alfa</p><p>Beta</p><p>Terceiro</p>'),
  );

  assert.equal(result.passages[1].status, 'failed');
  assert.equal(result.passages[1].stage, 'translation');
  assert.equal(calls.transport.length, 3);
  assert.equal(calls.alignment.length, 2);
});

test('LT-REG-561: reports blocked when all passages require review', async () => {
  const input = request(
    '<p><em>Alpha</em></p><p><strong>Beta</strong></p>',
  );

  const { deps } = dependencies({
    Alpha: 'Alfa',
    Beta: 'Segundo',
  });

  const result = await processContextualChapter(
    input,
    deps,
  );

  assert.equal(result.status, 'blocked');
  assert.equal(result.xhtml, input.originalXhtml);
  assert.equal(result.passages.length, 2);

  assert.ok(
    result.passages.every(
      passage => passage.status === 'needs-review',
    ),
  );
});

test('LT-REG-562: reports blocked when all provider calls fail', async () => {
  const input = request('<p>Alpha</p><p>Beta</p>');

  const { deps, calls } = dependencies({
    Alpha: new Error('Failure A'),
    Beta: new Error('Failure B'),
  });

  const result = await processContextualChapter(
    input,
    deps,
  );

  assert.equal(result.status, 'blocked');
  assert.equal(result.xhtml, input.originalXhtml);
  assert.equal(result.passages.length, 2);

  assert.ok(
    result.passages.every(
      passage => passage.status === 'failed',
    ),
  );

  assert.equal(calls.alignment.length, 0);
});

test('LT-REG-563: preserves chapters without translatable passages', async () => {
  const input = request(
    '<!-- preserved --><img src="cover.jpg"/>',
  );

  const { deps, calls } = dependencies();

  const result = await processContextualChapter(
    input,
    deps,
  );

  assert.equal(result.status, 'empty');
  assert.equal(result.xhtml, input.originalXhtml);
  assert.deepEqual(result.passages, []);
  assert.equal(calls.transport.length, 0);
  assert.equal(calls.alignment.length, 0);
});

test('LT-REG-564: rejects malformed XML before external calls', async () => {
  const input = request('<p>Alpha</q>');

  const { deps, calls } = dependencies();

  const result = await processContextualChapter(
    input,
    deps,
  );

  assert.equal(result.status, 'failed');
  assert.equal(result.stage, 'preparation');
  assert.equal(result.xhtml, input.originalXhtml);
  assert.deepEqual(result.passages, []);
  assert.equal(calls.transport.length, 0);
  assert.equal(calls.alignment.length, 0);
});

test('LT-REG-565: rejects invalid chapter metadata before external calls', async () => {
  const { deps, calls } = dependencies();

  for (const invalid of [
    { chapterId: '' },
    { targetLanguage: ' ' },
    { sourceLanguage: '' },
  ]) {
    const input = {
      ...request('<p>Alpha</p>'),
      ...invalid,
    };

    const result = await processContextualChapter(
      input,
      deps,
    );

    assert.equal(result.status, 'failed');
    assert.equal(result.stage, 'preparation');
    assert.equal(result.xhtml, input.originalXhtml);
  }

  assert.equal(calls.transport.length, 0);
  assert.equal(calls.alignment.length, 0);
});

test('LT-REG-566: preserves lexical surroundings and language metadata', async () => {
  const input = {
    ...request(''),
    originalXhtml:
      '<?xml version="1.0"?>\r\n' +
      chapter(
        '<!-- before -->\r\n' +
        '<p class=\'original\'>Alpha</p>' +
        '<img src="cover.jpg"/>' +
        '<p>Beta</p>\r\n',
      ),
  };

  const { deps, calls } = dependencies({
    Alpha: 'Alfa',
    Beta: 'Segundo',
  });

  const result = await processContextualChapter(
    input,
    deps,
  );

  assert.equal(result.status, 'completed');

  assert.equal(
    result.xhtml,
    input.originalXhtml
      .replace('Alpha', 'Alfa')
      .replace('Beta', 'Segundo'),
  );

  for (const alignment of calls.alignment) {
    assert.equal(alignment.sourceLanguage, 'en');
    assert.equal(alignment.targetLanguage, 'pt');
  }
});

test('LT-REG-567: preserves immutable inputs and deterministic results', async () => {
  const input = Object.freeze(
    request('<p>Alpha</p><p>Beta</p>'),
  );

  const { deps } = dependencies({
    Alpha: 'Alfa',
    Beta: 'Segundo',
  });

  Object.freeze(deps.alignmentStrategy);
  Object.freeze(deps);

  const before = JSON.stringify(input);

  const first = await processContextualChapter(
    input,
    deps,
  );

  const second = await processContextualChapter(
    input,
    deps,
  );

  assert.equal(first.status, 'completed');
  assert.deepEqual(first, second);
  assert.equal(JSON.stringify(input), before);
});
