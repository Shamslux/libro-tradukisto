import test from 'node:test';
import assert from 'node:assert/strict';

import {
  processContextualChapter,
} from '../dist/translation/contextualChapter.js';

import {
  deterministicAlignment,
} from '../dist/alignment/deterministicAlignment.js';

function chapter(body) {
  return (
    '<html xmlns="http://www.w3.org/1999/xhtml">' +
    '<body>' + body + '</body></html>'
  );
}

function request(body) {
  return {
    originalXhtml: chapter(body),
    chapterId: 'reports',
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

test('LT-REG-580: reconstructed chapter reports omit redundant XHTML', async () => {
  const result = await processContextualChapter(
    request('<p>Alpha</p>'),
    dependencies(() => 'Alfa'),
  );

  assert.equal(result.status, 'completed');
  assert.equal(result.xhtml, chapter('<p>Alfa</p>'));

  const report = result.passages[0];

  assert.equal(report.status, 'reconstructed');
  assert.equal(report.translatedText, 'Alfa');
  assert.equal(report.strategyId, deterministicAlignment.id);
  assert.ok(report.passageId);

  assert.equal(
    Object.hasOwn(report, 'xhtml'),
    false,
    'Redundant chapter XHTML retained in passage report.',
  );
});

test('LT-REG-581: chapter reports preserve review diagnostics', async () => {
  const input = request('<p>A <em>young man</em> arrived.</p>');

  const result = await processContextualChapter(
    input,
    dependencies(() => 'Um jovem chegou.'),
  );

  assert.equal(result.status, 'blocked');
  assert.equal(result.xhtml, input.originalXhtml);

  const report = result.passages[0];

  assert.equal(report.status, 'needs-review');
  assert.equal(report.translatedText, 'Um jovem chegou.');
  assert.equal(report.strategyId, deterministicAlignment.id);
  assert.ok(report.passageId);
  assert.ok(report.issues.length > 0);

  assert.ok(
    report.issues.some(
      issue => issue.code === 'ineligible-alignment',
    ),
  );

  assert.equal(Object.hasOwn(report, 'xhtml'), false);
});

test('LT-REG-582: chapter reports preserve failure diagnostics', async () => {
  const input = request('<p>Alpha</p>');

  const result = await processContextualChapter(
    input,
    dependencies(() => {
      throw new Error('Provider unavailable.');
    }),
  );

  assert.equal(result.status, 'blocked');
  assert.equal(result.xhtml, input.originalXhtml);

  const report = result.passages[0];

  assert.equal(report.status, 'failed');
  assert.equal(report.stage, 'translation');
  assert.equal(report.message, 'Provider unavailable.');
  assert.ok(report.passageId);
  assert.equal(Object.hasOwn(report, 'xhtml'), false);
});

test('LT-REG-583: multiple reconstructed passages retain compact reports', async () => {
  const count = 24;

  const source = Array.from(
    { length: count },
    (_, index) => `<p>Source ${index}</p>`,
  ).join('');

  const expected = Array.from(
    { length: count },
    (_, index) => `<p>Target ${index}</p>`,
  ).join('');

  const result = await processContextualChapter(
    request(source),
    dependencies(text => text.replace('Source', 'Target')),
  );

  assert.equal(result.status, 'completed');
  assert.equal(result.xhtml, chapter(expected));
  assert.equal(result.passages.length, count);

  assert.equal(
    new Set(
      result.passages.map(report => report.passageId),
    ).size,
    count,
  );

  assert.deepEqual(
    result.passages.map(report => report.translatedText),
    Array.from(
      { length: count },
      (_, index) => `Target ${index}`,
    ),
  );

  assert.ok(
    result.passages.every(
      report => report.status === 'reconstructed',
    ),
  );

  assert.ok(
    result.passages.every(
      report => !Object.hasOwn(report, 'xhtml'),
    ),
    'Redundant chapter XHTML retained in passage report.',
  );
});
