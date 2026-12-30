import test from 'node:test';
import assert from 'node:assert/strict';

import {
  processContextualChapter,
} from '../dist/translation/contextualChapter.js';

import {
  deterministicAlignment,
} from '../dist/alignment/deterministicAlignment.js';

import {
  validateStrictXml,
} from '../dist/reconstruction/strictXmlValidation.js';

function chapter(body) {
  return (
    '<html xmlns="http://www.w3.org/1999/xhtml">' +
    '<body>' + body + '</body></html>'
  );
}

function request(body) {
  return {
    originalXhtml: chapter(body),
    chapterId: 'integration',
    sourceLanguage: 'en',
    targetLanguage: 'pt',
  };
}

function dependencies(translate) {
  return {
    alignmentStrategy: deterministicAlignment,

    async transport(sources) {
      return {
        translations: sources.map(source => ({
          id: source.id,
          translatedText: translate(source.text),
        })),
      };
    },
  };
}

test('LT-REG-568: integrates real deterministic alignment', async () => {
  const result = await processContextualChapter(
    request('<p>Visit <em>London</em> today.</p>'),
    dependencies(() => 'Visite London hoje.'),
  );

  assert.equal(result.status, 'completed');

  assert.equal(
    result.xhtml,
    chapter('<p>Visite <em>London</em> hoje.</p>'),
  );

  assert.equal(
    result.passages[0].strategyId,
    'deterministic-exact-v1',
  );
});

test('LT-REG-569: preserves nested emphasis through the complete pipeline', async () => {
  const result = await processContextualChapter(
    request(
      '<p>Visit <strong>New <em>York</em></strong> today.</p>',
    ),
    dependencies(() => 'Visite New York hoje.'),
  );

  assert.equal(result.status, 'completed');

  assert.equal(
    result.xhtml,
    chapter(
      '<p>Visite <strong>New <em>York</em></strong> hoje.</p>',
    ),
  );
});

test('LT-REG-570: preserves source when translated emphasis cannot be aligned', async () => {
  const input = request(
    '<p>A <em>young man</em> arrived.</p>',
  );

  const result = await processContextualChapter(
    input,
    dependencies(() => 'Um jovem chegou.'),
  );

  assert.equal(result.status, 'blocked');
  assert.equal(result.xhtml, input.originalXhtml);
  assert.equal(result.passages[0].status, 'needs-review');

  assert.equal(
    result.passages[0].translatedText,
    'Um jovem chegou.',
  );
});

test('LT-REG-571: refuses ambiguous deterministic matches', async () => {
  const input = request(
    '<p>Visit <em>London</em> today.</p>',
  );

  const result = await processContextualChapter(
    input,
    dependencies(() => 'London ou London.'),
  );

  assert.equal(result.status, 'blocked');
  assert.equal(result.xhtml, input.originalXhtml);
  assert.equal(result.passages[0].status, 'needs-review');
});

test('LT-REG-572: preserves reference markup even when its text matches', async () => {
  const input = request(
    '<p>Read <a href="#note">note</a>.</p>',
  );

  const result = await processContextualChapter(
    input,
    dependencies(text => text),
  );

  assert.equal(result.status, 'blocked');
  assert.equal(result.xhtml, input.originalXhtml);
  assert.equal(result.passages[0].status, 'needs-review');
});

test('LT-REG-573: escapes provider text instead of interpreting it as markup', async () => {
  const result = await processContextualChapter(
    request('<p>Alpha</p>'),
    dependencies(() => 'A & B < C > D'),
  );

  assert.equal(result.status, 'completed');

  assert.equal(
    result.xhtml,
    chapter('<p>A &amp; B &lt; C &gt; D</p>'),
  );

  assert.doesNotThrow(
    () => validateStrictXml(result.xhtml),
  );
});

test('LT-REG-574: preserves supplementary Unicode through alignment and composition', async () => {
  const result = await processContextualChapter(
    request(
      '<!-- \u{1F600} --><p>Visit <em>London</em>.</p>',
    ),
    dependencies(() => '\u{1F600} Visite London.'),
  );

  assert.equal(result.status, 'completed');

  assert.equal(
    result.xhtml,
    chapter(
      '<!-- \u{1F600} --><p>\u{1F600} Visite <em>London</em>.</p>',
    ),
  );
});

test('LT-REG-575: isolates malformed provider responses', async () => {
  const input = request('<p>Alpha</p><p>Beta</p>');

  const deps = dependencies(() => 'Segundo');

  const validTransport = deps.transport;

  deps.transport = async sources => {
    if (sources[0].text === 'Alpha') {
      return {
        translations: [{
          id: 'unexpected-id',
          translatedText: 'Alfa',
        }],
      };
    }

    return validTransport(sources);
  };

  const result = await processContextualChapter(
    input,
    deps,
  );

  assert.equal(result.status, 'partial');

  assert.equal(
    result.xhtml,
    chapter('<p>Alpha</p><p>Segundo</p>'),
  );

  assert.equal(result.passages[0].status, 'failed');
  assert.equal(result.passages[0].stage, 'translation');
  assert.equal(result.passages[1].status, 'reconstructed');
});

test('LT-REG-576: preserves oversized passages without sending them to the provider', async () => {
  const input = request(
    '<p>Alpha Beta Gamma</p><p>Hi</p>',
  );

  const calls = [];

  const deps = dependencies(text => {
    calls.push(text);
    return 'Oi';
  });

  deps.limits = {
    maxUnits: 100,
    maxCharacters: 25000,
    maxUnitCharacters: 8,
  };

  const result = await processContextualChapter(
    input,
    deps,
  );

  assert.equal(result.status, 'partial');

  assert.equal(
    result.xhtml,
    chapter('<p>Alpha Beta Gamma</p><p>Oi</p>'),
  );

  assert.deepEqual(calls, ['Hi']);
  assert.equal(result.passages[0].status, 'failed');
  assert.equal(result.passages[0].stage, 'preparation');
});

test('LT-REG-577: accepts omitted source language throughout the pipeline', async () => {
  const input = request('<p>Alpha</p>');

  delete input.sourceLanguage;

  const deps = dependencies(() => 'Alfa');

  let observedLanguage = 'not-called';

  deps.alignmentStrategy = {
    id: deterministicAlignment.id,

    align(alignmentRequest) {
      observedLanguage = alignmentRequest.sourceLanguage;

      return deterministicAlignment.align(
        alignmentRequest,
      );
    },
  };

  const result = await processContextualChapter(
    input,
    deps,
  );

  assert.equal(result.status, 'completed');
  assert.equal(result.xhtml, chapter('<p>Alfa</p>'));
  assert.equal(observedLanguage, undefined);
});

test('LT-REG-578: snapshots request and dependency configuration across awaits', async () => {
  const input = request('<p>Alpha</p><p>Beta</p>');

  const observed = [];

  const deps = dependencies(text => text);

  deps.limits = {
    maxUnits: 100,
    maxCharacters: 25000,
    maxUnitCharacters: 2500,
  };

  deps.alignmentStrategy = {
    id: deterministicAlignment.id,

    align(alignmentRequest) {
      observed.push(alignmentRequest.targetLanguage);

      return deterministicAlignment.align(
        alignmentRequest,
      );
    },
  };

  let calls = 0;

  deps.transport = async sources => {
    await Promise.resolve();

    calls += 1;

    if (calls === 1) {
      input.targetLanguage = 'fr';
      input.originalXhtml = chapter('<p>Changed</p>');

      deps.limits.maxUnitCharacters = 1;

      deps.transport = async () => {
        throw new Error('Unexpected replacement transport.');
      };

      deps.alignmentStrategy = {
        id: 'replacement',

        align() {
          throw new Error('Unexpected replacement strategy.');
        },
      };
    }

    return {
      translations: sources.map(source => ({
        id: source.id,
        translatedText:
          source.text === 'Alpha' ? 'Alfa' : 'Segundo',
      })),
    };
  };

  const result = await processContextualChapter(
    input,
    deps,
  );

  assert.equal(result.status, 'completed');

  assert.equal(
    result.xhtml,
    chapter('<p>Alfa</p><p>Segundo</p>'),
  );

  assert.equal(calls, 2);
  assert.deepEqual(observed, ['pt', 'pt']);
});

test('LT-REG-579: preserves lexical surroundings across mixed outcomes', async () => {
  const originalXhtml =
    '<?xml version="1.0"?>\r\n' +
    chapter(
      '<!-- header -->\r\n' +
      '<p class=\'a\'>Alpha</p>' +
      '<img src="cover.jpg"/>' +
      '<p><em>Beta</em></p>' +
      '<p>Gamma</p>\r\n',
    );

  const input = {
    ...request(''),
    originalXhtml,
  };

  const result = await processContextualChapter(
    input,
    dependencies(text => ({
      Alpha: 'Primeira passagem',
      Beta: 'Segundo',
      Gamma: 'G',
    })[text]),
  );

  assert.equal(result.status, 'partial');

  assert.equal(
    result.xhtml,
    originalXhtml
      .replace('Alpha', 'Primeira passagem')
      .replace('Gamma', 'G'),
  );

  assert.deepEqual(
    result.passages.map(passage => passage.status),
    ['reconstructed', 'needs-review', 'reconstructed'],
  );

  assert.doesNotThrow(
    () => validateStrictXml(result.xhtml),
  );
});
